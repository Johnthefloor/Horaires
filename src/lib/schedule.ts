import type { Prisma, Shift } from "@prisma/client";
import { audit } from "./audit";
import { db } from "./db";
import { notify } from "./notifications";
import { ForbiddenError, canManageRestaurant, canManageSection, isScheduler, type RestaurantContext } from "./permissions";
import { ValidationError } from "./restaurants";
import {
  addDays,
  availableFor,
  formatDayLong,
  formatShiftTime,
  isDateStr,
  overlaps,
  shiftHours,
  shiftInterval,
  toDate,
  toDateStr,
  todayIn,
  weekDates,
  weekStart,
  weekdayOf,
} from "./time";

export { SHIFT_TAGS as ALLOWED_TAGS } from "./constants";

export type ShiftInput = {
  date: string;
  positionId: string;
  startMinute: number;
  endMinute: number | null;
  endApprox?: boolean;
  note?: string | null;
  tags?: string[];
  accessId?: string | null;
};

function assertScheduler(ctx: RestaurantContext) {
  if (!isScheduler(ctx)) throw new ForbiddenError("Seuls les gérants et les responsables de section modifient l'horaire.");
}

/** « Serveur, lundi 7 décembre, 17 h à 23 h (Julie) », pour le journal du propriétaire. */
async function shiftText(s: { positionId: string; accessId: string | null; date: Date; startMinute: number; endMinute: number | null }) {
  const [position, access] = await Promise.all([
    db.position.findUnique({ where: { id: s.positionId }, select: { name: true } }),
    s.accessId
      ? db.restaurantAccess.findUnique({ where: { id: s.accessId }, include: { membership: { include: { user: { select: { name: true } } } } } })
      : null,
  ]);
  const who = access ? access.membership.user.name : "à combler";
  return `${position?.name ?? "Poste"}, ${formatDayLong(toDateStr(s.date))}, ${formatShiftTime(s.startMinute, s.endMinute)} (${who})`;
}

function shiftDetails(s: Shift) {
  return { shiftId: s.id, date: toDateStr(s.date), positionId: s.positionId, accessId: s.accessId, startMinute: s.startMinute, endMinute: s.endMinute, note: s.note, status: s.status };
}

async function restaurantOf(ctx: RestaurantContext) {
  return db.restaurant.findUniqueOrThrow({ where: { id: ctx.restaurantId } });
}

function validateTimes(restaurant: { timeStepMinutes: number }, start: number, end: number | null) {
  const step = restaurant.timeStepMinutes;
  if (!Number.isInteger(start) || start < 0 || start >= 1440) throw new ValidationError("Heure de début invalide.");
  if (start % step !== 0) throw new ValidationError(`Les heures avancent par ${step} minutes dans ce restaurant.`);
  if (end != null) {
    if (!Number.isInteger(end) || end < 0 || end >= 1440 * 2) throw new ValidationError("Heure de fin invalide.");
    if (end % step !== 0) throw new ValidationError(`Les heures avancent par ${step} minutes dans ce restaurant.`);
    if (end === start) throw new ValidationError("La fin doit être différente du début.");
  }
}

function cleanTags(tags: string[] | undefined): string[] {
  const t = [...new Set((tags ?? []).map((x) => x.trim().toLowerCase()).filter(Boolean))];
  if (t.some((x) => x.length > 30)) throw new ValidationError("Étiquette trop longue.");
  return t;
}

function cleanNote(note: string | null | undefined): string | null {
  const n = note?.trim();
  if (!n) return null;
  if (n.length > 200) throw new ValidationError("Note trop longue (200 caractères maximum).");
  return n;
}

async function positionForSection(ctx: RestaurantContext, positionId: string) {
  const position = await db.position.findFirst({ where: { id: positionId, restaurantId: ctx.restaurantId } });
  if (!position) throw new ValidationError("Poste introuvable.");
  if (!canManageSection(ctx, position.sectionId)) throw new ForbiddenError("Vous ne gérez pas la section de ce poste.");
  return position;
}

async function shiftForManager(ctx: RestaurantContext, shiftId: string) {
  const shift = await db.shift.findFirst({ where: { id: shiftId, restaurantId: ctx.restaurantId }, include: { position: true } });
  if (!shift) throw new ValidationError("Quart introuvable.");
  if (!canManageSection(ctx, shift.position.sectionId)) throw new ForbiddenError("Vous ne gérez pas la section de ce quart.");
  return shift;
}

/**
 * Vérifie qu'un employé peut prendre ce quart : il a accès au restaurant,
 * et il ne travaille pas déjà au même moment (dans n'importe quel restaurant de l'organisation).
 */
export async function assertCanWork(
  restaurantId: string,
  accessId: string,
  slot: { date: string; startMinute: number; endMinute: number | null },
  ignoreShiftIds: string[] = [],
) {
  const access = await db.restaurantAccess.findFirst({
    where: { id: accessId, restaurantId, active: true },
    include: { membership: { include: { user: true } }, restaurant: true },
  });
  if (!access) throw new ValidationError("Cet employé n'est pas actif dans ce restaurant.");
  const interval = shiftInterval(slot.date, slot.startMinute, slot.endMinute, access.restaurant.closeMinute);
  const others = await db.shift.findMany({
    where: {
      id: { notIn: ignoreShiftIds },
      access: { membershipId: access.membershipId },
      date: { gte: toDate(addDays(slot.date, -1)), lte: toDate(addDays(slot.date, 1)) },
    },
    include: { restaurant: true },
  });
  const clash = others.find((o) =>
    overlaps(interval, shiftInterval(toDateStr(o.date), o.startMinute, o.endMinute, o.restaurant.closeMinute)),
  );
  if (clash) {
    const where = clash.restaurantId === restaurantId ? "" : ` à ${clash.restaurant.name}`;
    throw new ValidationError(
      `${access.membership.user.name} travaille déjà ${formatDayLong(toDateStr(clash.date))}, ${formatShiftTime(clash.startMinute, clash.endMinute)}${where}.`,
    );
  }
  return access;
}

async function notifyShiftChange(shift: Shift, accessIds: (string | null | undefined)[], text: string) {
  if (shift.status !== "PUBLISHED") return;
  const ids = accessIds.filter((x): x is string => !!x);
  if (!ids.length) return;
  const access = await db.restaurantAccess.findMany({ where: { id: { in: ids } }, include: { membership: true } });
  await notify(access.map((a) => a.membership.userId), text, "/app/horaire");
}

export async function createShift(ctx: RestaurantContext, input: ShiftInput) {
  assertScheduler(ctx);
  if (!isDateStr(input.date)) throw new ValidationError("Date invalide.");
  const restaurant = await restaurantOf(ctx);
  await positionForSection(ctx, input.positionId);
  validateTimes(restaurant, input.startMinute, input.endMinute);
  if (input.accessId) await assertCanWork(ctx.restaurantId, input.accessId, input);
  const created = await db.shift.create({
    data: {
      restaurantId: ctx.restaurantId,
      positionId: input.positionId,
      accessId: input.accessId ?? null,
      date: toDate(input.date),
      startMinute: input.startMinute,
      endMinute: input.endMinute,
      endApprox: input.endMinute == null ? false : !!input.endApprox,
      note: cleanNote(input.note),
      tags: cleanTags(input.tags),
    },
  });
  await audit(ctx, "shift.create", `a ajouté un quart : ${await shiftText(created)}`, shiftDetails(created));
  return created;
}

export async function updateShift(ctx: RestaurantContext, shiftId: string, input: Partial<ShiftInput>) {
  assertScheduler(ctx);
  const shift = await shiftForManager(ctx, shiftId);
  const restaurant = await restaurantOf(ctx);
  const next = {
    date: input.date ?? toDateStr(shift.date),
    positionId: input.positionId ?? shift.positionId,
    startMinute: input.startMinute ?? shift.startMinute,
    endMinute: input.endMinute === undefined ? shift.endMinute : input.endMinute,
    accessId: input.accessId === undefined ? shift.accessId : input.accessId,
  };
  if (!isDateStr(next.date)) throw new ValidationError("Date invalide.");
  if (input.positionId) await positionForSection(ctx, input.positionId);
  validateTimes(restaurant, next.startMinute, next.endMinute);
  if (next.accessId) await assertCanWork(ctx.restaurantId, next.accessId, next, [shift.id]);
  const updated = await db.shift.update({
    where: { id: shift.id },
    data: {
      date: toDate(next.date),
      positionId: next.positionId,
      startMinute: next.startMinute,
      endMinute: next.endMinute,
      endApprox: next.endMinute == null ? false : input.endApprox ?? shift.endApprox,
      note: input.note === undefined ? undefined : cleanNote(input.note),
      tags: input.tags === undefined ? undefined : cleanTags(input.tags),
      accessId: next.accessId,
    },
  });
  const label = `${formatDayLong(next.date)}, ${formatShiftTime(next.startMinute, next.endMinute)}`;
  if (shift.accessId !== next.accessId) {
    await notifyShiftChange(updated, [shift.accessId], `Un quart vous a été retiré : ${label}.`);
    await notifyShiftChange(updated, [next.accessId], `Nouveau quart à votre horaire : ${label}.`);
  } else {
    await notifyShiftChange(updated, [next.accessId], `Votre quart a changé : ${label}.`);
  }
  const [was, now] = [await shiftText(shift), await shiftText(updated)];
  if (was !== now || shift.note !== updated.note) {
    await audit(ctx, "shift.update", was === now ? `a modifié la note d'un quart : ${now}` : `a modifié un quart : ${was}, devenu ${now}`, {
      before: shiftDetails(shift),
      after: shiftDetails(updated),
    });
  }
  return updated;
}

/** Place un employé sur un quart (ou le retire avec null). */
export async function assignShift(ctx: RestaurantContext, shiftId: string, accessId: string | null) {
  return updateShift(ctx, shiftId, { accessId });
}

export async function deleteShift(ctx: RestaurantContext, shiftId: string) {
  assertScheduler(ctx);
  const shift = await shiftForManager(ctx, shiftId);
  const text = await shiftText(shift);
  await db.shift.delete({ where: { id: shift.id } });
  await audit(ctx, "shift.delete", `a supprimé un quart : ${text}`, shiftDetails(shift));
  await notifyShiftChange(shift, [shift.accessId], `Un quart a été retiré de votre horaire : ${formatDayLong(toDateStr(shift.date))}, ${formatShiftTime(shift.startMinute, shift.endMinute)}.`);
}

export async function setDayNote(ctx: RestaurantContext, date: string, text: string) {
  assertScheduler(ctx);
  if (!isDateStr(date)) throw new ValidationError("Date invalide.");
  const t = text.trim();
  if (t.length > 120) throw new ValidationError("Note trop longue (120 caractères maximum).");
  const key = { restaurantId_date: { restaurantId: ctx.restaurantId, date: toDate(date) } };
  if (!t) {
    const res = await db.dayNote.deleteMany({ where: { restaurantId: ctx.restaurantId, date: toDate(date) } });
    if (res.count) await audit(ctx, "day.note", `a effacé la note du ${formatDayLong(date)}`);
    return;
  }
  await db.dayNote.upsert({ where: key, update: { text: t }, create: { restaurantId: ctx.restaurantId, date: toDate(date), text: t } });
  await audit(ctx, "day.note", `a écrit la note du ${formatDayLong(date)} : « ${t} »`);
}

/** Quarts d'une semaine dans les sections que l'utilisateur gère. */
async function managedWeekShifts(ctx: RestaurantContext, start: string) {
  const shifts = await db.shift.findMany({
    where: { restaurantId: ctx.restaurantId, date: { gte: toDate(start), lte: toDate(addDays(start, 6)) } },
    include: { position: true },
    orderBy: [{ date: "asc" }, { startMinute: "asc" }],
  });
  return shifts.filter((s) => canManageSection(ctx, s.position.sectionId));
}

type CopySource = { dayOffset: number; positionId: string; accessId: string | null; startMinute: number; endMinute: number | null; endApprox: boolean; note: string | null; tags: string[] };

async function insertCopies(ctx: RestaurantContext, targetStart: string, items: CopySource[], withEmployees: boolean) {
  const existing = await managedWeekShifts(ctx, targetStart);
  if (existing.length > 0) {
    throw new ValidationError("Cette semaine contient déjà des quarts dans vos sections. Supprimez-les d'abord ou choisissez une autre semaine.");
  }
  const positions = await db.position.findMany({ where: { restaurantId: ctx.restaurantId, archived: false } });
  const allowed = new Set(positions.filter((p) => canManageSection(ctx, p.sectionId)).map((p) => p.id));
  const active = new Set(
    (await db.restaurantAccess.findMany({ where: { restaurantId: ctx.restaurantId, active: true }, select: { id: true } })).map((a) => a.id),
  );
  let skippedPeople = 0;
  let created = 0;
  for (const it of items) {
    if (!allowed.has(it.positionId)) continue;
    const date = addDays(targetStart, it.dayOffset);
    let accessId = withEmployees && it.accessId && active.has(it.accessId) ? it.accessId : null;
    if (accessId) {
      try {
        await assertCanWork(ctx.restaurantId, accessId, { date, startMinute: it.startMinute, endMinute: it.endMinute });
      } catch {
        accessId = null;
        skippedPeople++;
      }
    }
    await db.shift.create({
      data: {
        restaurantId: ctx.restaurantId,
        positionId: it.positionId,
        accessId,
        date: toDate(date),
        startMinute: it.startMinute,
        endMinute: it.endMinute,
        endApprox: it.endApprox,
        note: it.note,
        tags: it.tags,
      },
    });
    created++;
  }
  return { created, skippedPeople };
}

/** Copie une semaine sur une autre (sections gérées seulement). Les nouveaux quarts sont en brouillon. */
export async function copyWeek(ctx: RestaurantContext, fromStart: string, toStart: string, withEmployees: boolean) {
  assertScheduler(ctx);
  const source = await managedWeekShifts(ctx, fromStart);
  if (source.length === 0) throw new ValidationError("La semaine à copier ne contient aucun quart.");
  const offset = (d: Date) => Math.round((d.getTime() - toDate(fromStart).getTime()) / 86_400_000);
  const result = await insertCopies(
    ctx,
    toStart,
    source.map((s) => ({ ...s, dayOffset: offset(s.date) })),
    withEmployees,
  );
  await audit(ctx, "week.copy", `a copié la semaine du ${formatDayLong(fromStart)} vers celle du ${formatDayLong(toStart)} (${result.created} quarts)`);
  return result;
}

export async function saveWeekAsTemplate(ctx: RestaurantContext, start: string, name: string) {
  assertScheduler(ctx);
  const n = name.trim();
  if (!n) throw new ValidationError("Donnez un nom au gabarit.");
  const shifts = await managedWeekShifts(ctx, start);
  if (shifts.length === 0) throw new ValidationError("Cette semaine ne contient aucun quart.");
  const exists = await db.weekTemplate.findUnique({ where: { restaurantId_name: { restaurantId: ctx.restaurantId, name: n } } });
  if (exists) throw new ValidationError("Un gabarit porte déjà ce nom.");
  await audit(ctx, "template.create", `a enregistré le gabarit « ${n} » (${shifts.length} quarts)`);
  return db.weekTemplate.create({
    data: {
      restaurantId: ctx.restaurantId,
      name: n,
      shifts: {
        create: shifts.map((s) => ({
          dayOffset: Math.round((s.date.getTime() - toDate(start).getTime()) / 86_400_000),
          positionId: s.positionId,
          accessId: s.accessId,
          startMinute: s.startMinute,
          endMinute: s.endMinute,
          endApprox: s.endApprox,
          note: s.note,
          tags: s.tags,
        })),
      },
    },
  });
}

export async function applyTemplate(ctx: RestaurantContext, templateId: string, start: string, withEmployees: boolean) {
  assertScheduler(ctx);
  const template = await db.weekTemplate.findFirst({ where: { id: templateId, restaurantId: ctx.restaurantId }, include: { shifts: true } });
  if (!template) throw new ValidationError("Gabarit introuvable.");
  const result = await insertCopies(ctx, start, template.shifts, withEmployees);
  await audit(ctx, "template.apply", `a appliqué le gabarit « ${template.name} » à la semaine du ${formatDayLong(start)} (${result.created} quarts)`);
  return result;
}

export async function deleteTemplate(ctx: RestaurantContext, templateId: string) {
  if (!canManageRestaurant(ctx) && !isScheduler(ctx)) throw new ForbiddenError();
  const template = await db.weekTemplate.findFirst({ where: { id: templateId, restaurantId: ctx.restaurantId } });
  if (!template) return;
  await db.weekTemplate.delete({ where: { id: template.id } });
  await audit(ctx, "template.delete", `a supprimé le gabarit « ${template.name} »`);
}

/** Publie les brouillons de la semaine dans les sections gérées et avertit les employés touchés. */
export async function publishWeek(ctx: RestaurantContext, start: string) {
  assertScheduler(ctx);
  const drafts = (await managedWeekShifts(ctx, start)).filter((s) => s.status === "DRAFT");
  if (drafts.length === 0) return { published: 0, notified: 0 };
  await db.shift.updateMany({ where: { id: { in: drafts.map((d) => d.id) } }, data: { status: "PUBLISHED", publishedAt: new Date() } });
  const accessIds = [...new Set(drafts.map((d) => d.accessId).filter((x): x is string => !!x))];
  const access = await db.restaurantAccess.findMany({ where: { id: { in: accessIds } }, include: { membership: true, restaurant: true } });
  const restaurant = await restaurantOf(ctx);
  await notify(
    access.map((a) => a.membership.userId),
    `Votre horaire de la semaine du ${formatDayLong(start)} est publié (${restaurant.name}).`,
    "/app/horaire",
  );
  await audit(ctx, "week.publish", `a publié la semaine du ${formatDayLong(start)} (${drafts.length} quarts)`);
  return { published: drafts.length, notified: access.length };
}

// --- Lecture de la semaine pour la grille du gérant ---

export async function getManagerWeek(ctx: RestaurantContext, anyDate: string) {
  assertScheduler(ctx);
  const restaurant = await restaurantOf(ctx);
  const start = weekStart(anyDate, restaurant.weekStartsOn);
  const days = weekDates(start);
  const from = toDate(start);
  const to = toDate(days[6]);
  const fullRestaurant = canManageRestaurant(ctx);

  const [sections, shifts, notes, team, templates, leaves] = await Promise.all([
    db.section.findMany({
      where: { restaurantId: ctx.restaurantId },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      include: { positions: { where: { archived: false }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] } },
    }),
    db.shift.findMany({
      where: { restaurantId: ctx.restaurantId, date: { gte: from, lte: to } },
      include: { position: true },
      orderBy: [{ date: "asc" }, { startMinute: "asc" }],
    }),
    db.dayNote.findMany({ where: { restaurantId: ctx.restaurantId, date: { gte: from, lte: to } } }),
    db.restaurantAccess.findMany({
      where: { restaurantId: ctx.restaurantId, active: true },
      include: {
        membership: { include: { user: { include: { weeklyAvailability: true, availabilityExceptions: { where: { date: { gte: from, lte: to } } } } } } },
        positions: { include: { position: true } },
      },
      orderBy: { membership: { user: { name: "asc" } } },
    }),
    db.weekTemplate.findMany({ where: { restaurantId: ctx.restaurantId }, orderBy: { name: "asc" }, include: { _count: { select: { shifts: true } } } }),
    db.request.findMany({
      where: {
        restaurantId: ctx.restaurantId,
        type: { in: ["TIME_OFF", "SICK"] },
        status: "APPROVED",
        startDate: { lte: to },
        endDate: { gte: from },
      },
    }),
  ]);

  // Quarts de ces employés dans les autres restaurants de l'organisation (pour voir les conflits).
  const membershipIds = team.map((t) => t.membershipId);
  const elsewhere = await db.shift.findMany({
    where: {
      restaurantId: { not: ctx.restaurantId },
      date: { gte: from, lte: to },
      access: { membershipId: { in: membershipIds } },
    },
    include: { restaurant: true, access: true },
  });

  const manageable = new Set(sections.filter((s) => canManageSection(ctx, s.id)).map((s) => s.id));
  const visibleShifts = shifts.filter((s) => manageable.has(s.position.sectionId));
  const rateVisible = (positionSectionIds: string[]) =>
    fullRestaurant || (positionSectionIds.length > 0 && positionSectionIds.every((id) => manageable.has(id)));

  const employees = team
    .filter((t) => fullRestaurant || t.positions.some((p) => manageable.has(p.position.sectionId)) || visibleShifts.some((s) => s.accessId === t.id))
    .map((t) => {
      const user = t.membership.user;
      const weekly = new Map(user.weeklyAvailability.map((w) => [w.weekday, w]));
      const exceptions = new Map(user.availabilityExceptions.map((e) => [toDateStr(e.date), e]));
      const sectionIds = t.positions.map((p) => p.position.sectionId);
      return {
        accessId: t.id,
        name: user.name,
        role: t.role,
        positionIds: t.positions.map((p) => p.positionId),
        hourlyRateCents: rateVisible(sectionIds) ? t.hourlyRateCents : null,
        availability: days.map((d) => {
          const w = weekly.get(weekdayOf(d));
          const e = exceptions.get(d);
          return {
            day: availableFor(0, w, e),
            evening: availableFor(1000, w, e),
            note: e?.note ?? null,
          };
        }),
        leaves: days.map((d) => {
          const l = leaves.find(
            (r) => r.requesterAccessId === t.id && r.startDate && r.endDate && toDateStr(r.startDate) <= d && toDateStr(r.endDate) >= d,
          );
          return l ? (l.type === "SICK" ? "Malade" : "Congé") : null;
        }),
        elsewhere: elsewhere
          .filter((s) => s.access?.membershipId === t.membershipId)
          .map((s) => ({
            date: toDateStr(s.date),
            label: `${s.restaurant.name} ${formatShiftTime(s.startMinute, s.endMinute)}`,
            hours: shiftHours(s.startMinute, s.endMinute, s.restaurant.closeMinute),
          })),
      };
    });

  return {
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      timeStepMinutes: restaurant.timeStepMinutes,
      closeMinute: restaurant.closeMinute,
      weekStartsOn: restaurant.weekStartsOn,
    },
    canSeeCosts: true,
    today: todayIn(restaurant.timezone),
    start,
    days,
    prevWeek: addDays(start, -7),
    nextWeek: addDays(start, 7),
    sections: sections.map((s) => ({
      id: s.id,
      name: s.name,
      color: s.color,
      canManage: manageable.has(s.id),
      positions: s.positions.map((p) => ({ id: p.id, name: p.name, color: p.color })),
    })),
    shifts: visibleShifts.map((s) => ({
      id: s.id,
      date: toDateStr(s.date),
      positionId: s.positionId,
      sectionId: s.position.sectionId,
      accessId: s.accessId,
      startMinute: s.startMinute,
      endMinute: s.endMinute,
      endApprox: s.endApprox,
      note: s.note,
      tags: s.tags,
      status: s.status,
      hours: shiftHours(s.startMinute, s.endMinute, restaurant.closeMinute),
    })),
    notes: Object.fromEntries(notes.map((n) => [toDateStr(n.date), n.text])),
    employees,
    templates: templates.map((t) => ({ id: t.id, name: t.name, count: t._count.shifts })),
  };
}

export type ManagerWeek = Awaited<ReturnType<typeof getManagerWeek>>;

// --- Vues employé ---

/** Quarts publiés d'une personne, dans tous ses restaurants. */
export async function myShifts(userId: string, from: string, days = 21) {
  const shifts = await db.shift.findMany({
    where: {
      status: "PUBLISHED",
      access: { membership: { userId }, active: true },
      date: { gte: toDate(from), lte: toDate(addDays(from, days - 1)) },
    },
    include: { position: true, restaurant: true },
    orderBy: [{ date: "asc" }, { startMinute: "asc" }],
  });
  const notes = await db.dayNote.findMany({
    where: { restaurantId: { in: [...new Set(shifts.map((s) => s.restaurantId))] }, date: { gte: toDate(from), lte: toDate(addDays(from, days - 1)) } },
  });
  return shifts.map((s) => ({
    id: s.id,
    date: toDateStr(s.date),
    restaurantId: s.restaurantId,
    restaurantName: s.restaurant.name,
    position: s.position.name,
    color: s.position.color,
    time: formatShiftTime(s.startMinute, s.endMinute, { endApprox: s.endApprox, hideEnd: !s.restaurant.showEndTime }),
    hours: shiftHours(s.startMinute, s.endMinute, s.restaurant.closeMinute),
    note: s.note,
    tags: s.tags,
    dayNote: notes.find((n) => n.restaurantId === s.restaurantId && toDateStr(n.date) === toDateStr(s.date))?.text ?? null,
  }));
}

/** Horaire publié de l'équipe pour une semaine, selon ce que l'employé a le droit de voir. */
export async function teamWeek(ctx: RestaurantContext, anyDate: string) {
  const restaurant = await restaurantOf(ctx);
  const start = weekStart(anyDate, restaurant.weekStartsOn);
  const days = weekDates(start);
  const manager = isScheduler(ctx);
  let sectionFilter: Prisma.ShiftWhereInput = {};
  if (!manager && restaurant.employeeVisibility === "SECTION") {
    const mine = ctx.accessId
      ? await db.employeePosition.findMany({ where: { accessId: ctx.accessId }, include: { position: true } })
      : [];
    sectionFilter = { position: { sectionId: { in: [...new Set(mine.map((m) => m.position.sectionId))] } } };
  }
  const [shifts, notes] = await Promise.all([
    db.shift.findMany({
      where: { restaurantId: ctx.restaurantId, status: "PUBLISHED", date: { gte: toDate(start), lte: toDate(days[6]) }, ...sectionFilter },
      include: { position: { include: { section: true } }, access: { include: { membership: { include: { user: true } } } } },
      orderBy: [{ date: "asc" }, { startMinute: "asc" }],
    }),
    db.dayNote.findMany({ where: { restaurantId: ctx.restaurantId, date: { gte: toDate(start), lte: toDate(days[6]) } } }),
  ]);
  const hideEnd = !manager && !restaurant.showEndTime;
  return {
    restaurantName: restaurant.name,
    visibility: restaurant.employeeVisibility,
    start,
    prevWeek: addDays(start, -7),
    nextWeek: addDays(start, 7),
    days: days.map((d) => ({
      date: d,
      note: notes.find((n) => toDateStr(n.date) === d)?.text ?? null,
      shifts: shifts
        .filter((s) => toDateStr(s.date) === d)
        .map((s) => ({
          id: s.id,
          name: s.access?.membership.user.name ?? "À combler",
          mine: !!ctx.accessId && s.accessId === ctx.accessId,
          open: !s.accessId,
          position: s.position.name,
          section: s.position.section.name,
          color: s.position.color,
          time: formatShiftTime(s.startMinute, s.endMinute, { endApprox: s.endApprox, hideEnd }),
        })),
    })),
  };
}

// --- Disponibilités ---

export async function getAvailability(userId: string) {
  const [weekly, exceptions] = await Promise.all([
    db.weeklyAvailability.findMany({ where: { userId } }),
    db.availabilityException.findMany({ where: { userId, date: { gte: new Date(Date.now() - 86_400_000) } }, orderBy: { date: "asc" } }),
  ]);
  const byDay = new Map(weekly.map((w) => [w.weekday, w]));
  return {
    weekly: Array.from({ length: 7 }, (_, weekday) => ({
      weekday,
      day: byDay.get(weekday)?.day ?? true,
      evening: byDay.get(weekday)?.evening ?? true,
    })),
    exceptions: exceptions.map((e) => ({ id: e.id, date: toDateStr(e.date), day: e.day, evening: e.evening, note: e.note })),
  };
}

export async function setWeeklyAvailability(userId: string, rows: { weekday: number; day: boolean; evening: boolean }[]) {
  if (rows.some((r) => r.weekday < 0 || r.weekday > 6)) throw new ValidationError("Jour invalide.");
  await db.$transaction(
    rows.map((r) =>
      db.weeklyAvailability.upsert({
        where: { userId_weekday: { userId, weekday: r.weekday } },
        update: { day: r.day, evening: r.evening },
        create: { userId, weekday: r.weekday, day: r.day, evening: r.evening },
      }),
    ),
  );
}

export async function setAvailabilityException(userId: string, input: { date: string; day: boolean; evening: boolean; note?: string }) {
  if (!isDateStr(input.date)) throw new ValidationError("Date invalide.");
  const note = input.note?.trim() || null;
  await db.availabilityException.upsert({
    where: { userId_date: { userId, date: toDate(input.date) } },
    update: { day: input.day, evening: input.evening, note },
    create: { userId, date: toDate(input.date), day: input.day, evening: input.evening, note },
  });
}

export async function deleteAvailabilityException(userId: string, id: string) {
  await db.availabilityException.deleteMany({ where: { id, userId } });
}
