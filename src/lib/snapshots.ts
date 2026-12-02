import type { Prisma, RestaurantRole, ShiftStatus } from "@prisma/client";
import { audit } from "./audit";
import { db } from "./db";
import { ForbiddenError, isOwner, type RestaurantContext } from "./permissions";
import { ValidationError } from "./restaurants";
import { addDays, formatDayLong, toDate, toDateStr } from "./time";

/** Combien de jours on garde les copies, et jusqu'où l'horaire est copié dans le passé. */
export const KEEP_DAYS = 8;
const SHIFT_HISTORY_DAYS = 45;

type SnapShift = {
  id: string; date: string; positionId: string; accessId: string | null; startMinute: number; endMinute: number | null;
  endApprox: boolean; note: string | null; tags: string[]; status: ShiftStatus; publishedAt: string | null;
};
export type SnapshotData = {
  version: 1;
  shiftsFrom: string;
  restaurant: { name: string; timeStepMinutes: number; showEndTime: boolean; employeeVisibility: "SECTION" | "RESTAURANT"; replacementApproval: boolean; weekStartsOn: number; closeMinute: number };
  sections: { id: string; name: string; color: string; sortOrder: number }[];
  positions: { id: string; sectionId: string; name: string; color: string; sortOrder: number; archived: boolean }[];
  team: { accessId: string; role: RestaurantRole; active: boolean; hourlyRateCents: number | null; positionIds: string[]; managedSectionIds: string[] }[];
  shifts: SnapShift[];
  dayNotes: { date: string; text: string }[];
  templates: { name: string; shifts: { dayOffset: number; positionId: string; accessId: string | null; startMinute: number; endMinute: number | null; endApprox: boolean; note: string | null; tags: string[] }[] }[];
};

async function captureData(restaurantId: string): Promise<SnapshotData> {
  const shiftsFrom = addDays(toDateStr(new Date()), -SHIFT_HISTORY_DAYS);
  const r = await db.restaurant.findUniqueOrThrow({
    where: { id: restaurantId },
    include: {
      sections: true,
      positions: true,
      access: { include: { positions: true, managedSections: true } },
      shifts: { where: { date: { gte: toDate(shiftsFrom) } } },
      dayNotes: { where: { date: { gte: toDate(shiftsFrom) } } },
      templates: { include: { shifts: true } },
    },
  });
  return {
    version: 1,
    shiftsFrom,
    restaurant: {
      name: r.name, timeStepMinutes: r.timeStepMinutes, showEndTime: r.showEndTime, employeeVisibility: r.employeeVisibility,
      replacementApproval: r.replacementApproval, weekStartsOn: r.weekStartsOn, closeMinute: r.closeMinute,
    },
    sections: r.sections.map((s) => ({ id: s.id, name: s.name, color: s.color, sortOrder: s.sortOrder })),
    positions: r.positions.map((p) => ({ id: p.id, sectionId: p.sectionId, name: p.name, color: p.color, sortOrder: p.sortOrder, archived: p.archived })),
    team: r.access.map((a) => ({
      accessId: a.id, role: a.role, active: a.active, hourlyRateCents: a.hourlyRateCents,
      positionIds: a.positions.map((p) => p.positionId), managedSectionIds: a.managedSections.map((m) => m.sectionId),
    })),
    shifts: r.shifts.map((s) => ({
      id: s.id, date: toDateStr(s.date), positionId: s.positionId, accessId: s.accessId, startMinute: s.startMinute, endMinute: s.endMinute,
      endApprox: s.endApprox, note: s.note, tags: s.tags, status: s.status, publishedAt: s.publishedAt?.toISOString() ?? null,
    })),
    dayNotes: r.dayNotes.map((d) => ({ date: toDateStr(d.date), text: d.text })),
    templates: r.templates.map((t) => ({
      name: t.name,
      shifts: t.shifts.map((s) => ({ dayOffset: s.dayOffset, positionId: s.positionId, accessId: s.accessId, startMinute: s.startMinute, endMinute: s.endMinute, endApprox: s.endApprox, note: s.note, tags: s.tags })),
    })),
  };
}

export async function takeSnapshot(restaurantId: string, kind: "auto" | "avant-retour" = "auto") {
  const data = await captureData(restaurantId);
  return db.restaurantSnapshot.create({ data: { restaurantId, kind, data: data as unknown as Prisma.InputJsonValue } });
}

/**
 * Copie de nuit : une par restaurant et par jour, et on efface celles de plus de KEEP_DAYS jours.
 * Appelée chaque heure par le serveur (voir instrumentation.ts).
 */
export async function runNightlySnapshots(now = new Date()) {
  const restaurants = await db.restaurant.findMany({ select: { id: true, timezone: true } });
  let taken = 0;
  for (const r of restaurants) {
    // Vers 3 h du matin (heure du restaurant), ou tout de suite s'il n'y a aucune copie depuis 30 heures.
    const hour = Number(new Intl.DateTimeFormat("en-CA", { hour: "numeric", hourCycle: "h23", timeZone: r.timezone }).format(now));
    const night = hour >= 3 && hour < 6;
    const since = new Date(now.getTime() - (night ? 20 : 30) * 3_600_000);
    const recent = await db.restaurantSnapshot.findFirst({ where: { restaurantId: r.id, kind: "auto", createdAt: { gte: since } } });
    if (recent) continue;
    await takeSnapshot(r.id, "auto");
    taken++;
  }
  await db.restaurantSnapshot.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - KEEP_DAYS * 86_400_000) } } });
  return taken;
}

export async function listSnapshots(ctx: RestaurantContext) {
  if (!isOwner(ctx)) throw new ForbiddenError("Seul le propriétaire revient en arrière.");
  return db.restaurantSnapshot.findMany({
    where: { restaurantId: ctx.restaurantId },
    select: { id: true, kind: true, createdAt: true },
    orderBy: { createdAt: "desc" },
  });
}

/**
 * Remet le restaurant dans l'état de la copie : réglages, sections, postes, équipe (rôles, postes, taux, actifs),
 * horaire (à partir de shiftsFrom), notes du jour et gabarits. Une copie de l'état actuel est prise d'abord,
 * pour pouvoir annuler le retour. Les comptes, messages, disponibilités et demandes ne sont pas touchés.
 * Les personnes arrivées après la copie sont retirées de l'équipe (pas effacées).
 */
export async function restoreSnapshot(ctx: RestaurantContext, snapshotId: string) {
  if (!isOwner(ctx)) throw new ForbiddenError("Seul le propriétaire revient en arrière.");
  const snap = await db.restaurantSnapshot.findFirst({ where: { id: snapshotId, restaurantId: ctx.restaurantId } });
  if (!snap) throw new ValidationError("Cette copie n'existe plus.");
  const d = snap.data as unknown as SnapshotData;
  await takeSnapshot(ctx.restaurantId, "avant-retour");
  const rid = ctx.restaurantId;

  await db.$transaction(
    async (tx) => {
      await tx.restaurant.update({ where: { id: rid }, data: d.restaurant });

      // Noms temporaires pour éviter les conflits de noms pendant les changements.
      await tx.$executeRaw`UPDATE "Section" SET name = name || ' ~' || id WHERE "restaurantId" = ${rid}`;
      await tx.$executeRaw`UPDATE "Position" SET name = name || ' ~' || id WHERE "restaurantId" = ${rid}`;
      for (const s of d.sections) {
        await tx.section.upsert({ where: { id: s.id }, update: { name: s.name, color: s.color, sortOrder: s.sortOrder }, create: { ...s, restaurantId: rid } });
      }
      for (const p of d.positions) {
        await tx.position.upsert({
          where: { id: p.id },
          update: { name: p.name, color: p.color, sortOrder: p.sortOrder, archived: p.archived, sectionId: p.sectionId },
          create: { ...p, restaurantId: rid },
        });
      }

      // Horaire : les quarts créés après la copie disparaissent, les autres reprennent leur état.
      const keepShiftIds = d.shifts.map((s) => s.id);
      await tx.shift.deleteMany({ where: { restaurantId: rid, date: { gte: toDate(d.shiftsFrom) }, id: { notIn: keepShiftIds } } });
      const accessIds = new Set((await tx.restaurantAccess.findMany({ where: { restaurantId: rid }, select: { id: true } })).map((a) => a.id));
      for (const s of d.shifts) {
        const data = {
          date: toDate(s.date), positionId: s.positionId, accessId: s.accessId && accessIds.has(s.accessId) ? s.accessId : null,
          startMinute: s.startMinute, endMinute: s.endMinute, endApprox: s.endApprox, note: s.note, tags: s.tags, status: s.status,
          publishedAt: s.publishedAt ? new Date(s.publishedAt) : null,
        };
        await tx.shift.upsert({ where: { id: s.id }, update: data, create: { id: s.id, restaurantId: rid, ...data } });
      }

      // Postes et sections ajoutés après la copie : effacés s'ils ne servent plus, sinon archivés.
      const extraPositions = await tx.position.findMany({ where: { restaurantId: rid, id: { notIn: d.positions.map((p) => p.id) } }, include: { _count: { select: { shifts: true } } } });
      for (const p of extraPositions) {
        if (p._count.shifts === 0) await tx.position.delete({ where: { id: p.id } });
        else await tx.position.update({ where: { id: p.id }, data: { archived: true, name: p.name.replace(/ ~[^~]+$/, "") + " (archivé)" } });
      }
      const extraSections = await tx.section.findMany({ where: { restaurantId: rid, id: { notIn: d.sections.map((s) => s.id) } }, include: { _count: { select: { positions: true } } } });
      for (const s of extraSections) {
        if (s._count.positions === 0) await tx.section.delete({ where: { id: s.id } });
        else await tx.section.update({ where: { id: s.id }, data: { name: s.name.replace(/ ~[^~]+$/, "") + " (ancienne)" } });
      }

      // Équipe.
      const inSnap = new Map(d.team.map((t) => [t.accessId, t]));
      for (const id of accessIds) {
        const t = inSnap.get(id);
        if (!t) {
          await tx.restaurantAccess.update({ where: { id }, data: { active: false } });
          continue;
        }
        await tx.restaurantAccess.update({ where: { id }, data: { role: t.role, active: t.active, hourlyRateCents: t.hourlyRateCents } });
        await tx.employeePosition.deleteMany({ where: { accessId: id } });
        await tx.employeePosition.createMany({ data: t.positionIds.map((positionId) => ({ accessId: id, positionId })) });
        await tx.managedSection.deleteMany({ where: { accessId: id } });
        await tx.managedSection.createMany({ data: t.managedSectionIds.map((sectionId) => ({ accessId: id, sectionId })) });
      }

      // Notes du jour et gabarits.
      await tx.dayNote.deleteMany({ where: { restaurantId: rid, date: { gte: toDate(d.shiftsFrom) } } });
      if (d.dayNotes.length) await tx.dayNote.createMany({ data: d.dayNotes.map((n) => ({ restaurantId: rid, date: toDate(n.date), text: n.text })) });
      await tx.weekTemplate.deleteMany({ where: { restaurantId: rid } });
      for (const t of d.templates) {
        await tx.weekTemplate.create({
          data: { restaurantId: rid, name: t.name, shifts: { create: t.shifts.map((s) => ({ ...s, accessId: s.accessId && accessIds.has(s.accessId) ? s.accessId : null })) } },
        });
      }
    },
    { timeout: 120_000, maxWait: 10_000 },
  );

  const when = `${formatDayLong(toDateStr(snap.createdAt))}, ${snap.createdAt.toLocaleTimeString("fr-CA", { hour: "2-digit", minute: "2-digit", timeZone: "America/Toronto" })}`;
  await audit(ctx, "backup.restore", `est revenu à l'état du ${when}`, { snapshotId: snap.id });
}
