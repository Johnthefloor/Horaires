import type { Prisma, Request, RequestType } from "@prisma/client";
import { db } from "./db";
import { notify, sectionManagerUserIds } from "./notifications";
import { ForbiddenError, canManageRestaurant, canManageSection, type RestaurantContext } from "./permissions";
import { ValidationError } from "./restaurants";
import { assertCanWork } from "./schedule";
import { formatDayLong, formatShiftTime, isDateStr, toDate, toDateStr, todayIn } from "./time";
import { audit } from "./audit";

export const REQUEST_LABEL: Record<RequestType, string> = {
  TIME_OFF: "Congé",
  SICK: "Maladie",
  REPLACEMENT: "Remplacement",
  SWAP: "Échange",
  CLAIM: "Quart à combler",
};

function requireAccess(ctx: RestaurantContext): string {
  if (!ctx.accessId) throw new ForbiddenError("Vous n'êtes pas employé de ce restaurant.");
  return ctx.accessId;
}

async function userIdOfAccess(accessId: string) {
  const a = await db.restaurantAccess.findUniqueOrThrow({ where: { id: accessId }, include: { membership: { include: { user: true } } } });
  return { userId: a.membership.userId, name: a.membership.user.name };
}

async function shiftLabel(shiftId: string) {
  const s = await db.shift.findUniqueOrThrow({ where: { id: shiftId }, include: { position: true } });
  return `${s.position.name}, ${formatDayLong(toDateStr(s.date))}, ${formatShiftTime(s.startMinute, s.endMinute)}`;
}

/** Quart à soi, publié, pas encore passé. */
async function ownFutureShift(ctx: RestaurantContext, shiftId: string) {
  const accessId = requireAccess(ctx);
  const shift = await db.shift.findFirst({
    where: { id: shiftId, restaurantId: ctx.restaurantId, accessId, status: "PUBLISHED" },
    include: { position: true, restaurant: true },
  });
  if (!shift) throw new ValidationError("Ce quart n'est pas à vous ou n'est pas publié.");
  if (toDateStr(shift.date) < todayIn(shift.restaurant.timezone)) throw new ValidationError("Ce quart est déjà passé.");
  return shift;
}

async function hasPosition(accessId: string, positionId: string) {
  return !!(await db.employeePosition.findUnique({ where: { accessId_positionId: { accessId, positionId } } }));
}

async function openRequestForShift(shiftId: string) {
  return db.request.findFirst({ where: { shiftId, status: { in: ["OPEN", "PENDING"] }, type: { in: ["REPLACEMENT", "SWAP", "CLAIM"] } } });
}

async function approvalRequired(restaurantId: string) {
  return (await db.restaurant.findUniqueOrThrow({ where: { id: restaurantId } })).replacementApproval;
}

/** Sections touchées par une demande, pour savoir qui l'approuve. */
async function requestSectionIds(req: Request): Promise<string[]> {
  if (req.shiftId) {
    const s = await db.shift.findUnique({ where: { id: req.shiftId }, include: { position: true } });
    if (s) return [s.position.sectionId];
  }
  const positions = await db.employeePosition.findMany({ where: { accessId: req.requesterAccessId }, include: { position: true } });
  return [...new Set(positions.map((p) => p.position.sectionId))];
}

async function notifyManagers(restaurantId: string, sectionIds: string[], text: string) {
  const ids = new Set<string>();
  if (sectionIds.length === 0) {
    const r = await db.restaurant.findUniqueOrThrow({ where: { id: restaurantId } });
    const managers = await db.restaurantAccess.findMany({ where: { restaurantId, role: "MANAGER", active: true }, include: { membership: true } });
    managers.forEach((m) => ids.add(m.membership.userId));
    (await db.membership.findMany({ where: { orgId: r.orgId, role: "OWNER" } })).forEach((o) => ids.add(o.userId));
  }
  for (const s of sectionIds) (await sectionManagerUserIds(restaurantId, s)).forEach((id) => ids.add(id));
  await notify([...ids], text, `/app/restaurants/${restaurantId}/demandes`, "REQUESTS");
}

export function canDecide(ctx: RestaurantContext, sectionIds: string[]): boolean {
  if (canManageRestaurant(ctx)) return true;
  return sectionIds.length > 0 && sectionIds.every((id) => canManageSection(ctx, id));
}

// --- Congés et maladie ---

export async function requestTimeOff(ctx: RestaurantContext, input: { startDate: string; endDate: string; reason?: string }) {
  const accessId = requireAccess(ctx);
  if (!isDateStr(input.startDate) || !isDateStr(input.endDate)) throw new ValidationError("Dates invalides.");
  if (input.endDate < input.startDate) throw new ValidationError("La date de fin doit suivre la date de début.");
  const req = await db.request.create({
    data: {
      restaurantId: ctx.restaurantId,
      type: "TIME_OFF",
      status: "PENDING",
      requesterAccessId: accessId,
      startDate: toDate(input.startDate),
      endDate: toDate(input.endDate),
      reason: input.reason?.trim() || null,
    },
  });
  const me = await userIdOfAccess(accessId);
  await notifyManagers(ctx.restaurantId, await requestSectionIds(req), `${me.name} demande un congé du ${formatDayLong(input.startDate)} au ${formatDayLong(input.endDate)}.`);
  return req;
}

/** Maladie : le quart devient « à combler » tout de suite et les gérants sont alertés. */
export async function declareSick(ctx: RestaurantContext, shiftId: string, reason?: string) {
  const accessId = requireAccess(ctx);
  const shift = await ownFutureShift(ctx, shiftId);
  const pending = await openRequestForShift(shift.id);
  const req = await db.$transaction(async (tx) => {
    if (pending) await tx.request.update({ where: { id: pending.id }, data: { status: "CANCELLED" } });
    await tx.shift.update({ where: { id: shift.id }, data: { accessId: null } });
    return tx.request.create({
      data: {
        restaurantId: ctx.restaurantId,
        type: "SICK",
        status: "APPROVED",
        requesterAccessId: accessId,
        shiftId: shift.id,
        startDate: shift.date,
        endDate: shift.date,
        reason: reason?.trim() || null,
        decidedAt: new Date(),
      },
    });
  });
  const me = await userIdOfAccess(accessId);
  await notifyManagers(
    ctx.restaurantId,
    [shift.position.sectionId],
    `Maladie : ${me.name} ne peut pas faire son quart (${await shiftLabel(shift.id)}). Le quart est maintenant à combler.`,
  );
  return req;
}

// --- Remplacements et quarts à combler ---

export async function offerReplacement(ctx: RestaurantContext, shiftId: string) {
  const accessId = requireAccess(ctx);
  const shift = await ownFutureShift(ctx, shiftId);
  if (await openRequestForShift(shift.id)) throw new ValidationError("Une demande est déjà en cours pour ce quart.");
  const req = await db.request.create({
    data: { restaurantId: ctx.restaurantId, type: "REPLACEMENT", status: "OPEN", requesterAccessId: accessId, shiftId: shift.id },
  });
  const colleagues = await db.restaurantAccess.findMany({
    where: { restaurantId: ctx.restaurantId, active: true, id: { not: accessId }, positions: { some: { positionId: shift.positionId } } },
    include: { membership: true },
  });
  const me = await userIdOfAccess(accessId);
  await notify(
    colleagues.map((c) => c.membership.userId),
    `${me.name} cherche un remplaçant : ${await shiftLabel(shift.id)}.`,
    "/app/demandes",
    "REQUESTS",
  );
  return req;
}

async function applyTake(req: Request, takerAccessId: string) {
  await db.$transaction([
    db.shift.update({ where: { id: req.shiftId! }, data: { accessId: takerAccessId } }),
    db.request.update({ where: { id: req.id }, data: { status: "APPROVED", takerAccessId, decidedAt: new Date() } }),
  ]);
}

export async function takeReplacement(ctx: RestaurantContext, requestId: string) {
  const accessId = requireAccess(ctx);
  const req = await db.request.findFirst({ where: { id: requestId, restaurantId: ctx.restaurantId, type: "REPLACEMENT", status: "OPEN" } });
  if (!req || !req.shiftId) throw new ValidationError("Ce remplacement n'est plus offert.");
  if (req.requesterAccessId === accessId) throw new ValidationError("C'est votre propre quart.");
  const shift = await db.shift.findUniqueOrThrow({ where: { id: req.shiftId } });
  if (!(await hasPosition(accessId, shift.positionId))) throw new ForbiddenError("Ce quart est pour un poste que vous n'occupez pas.");
  await assertCanWork(ctx.restaurantId, accessId, { date: toDateStr(shift.date), startMinute: shift.startMinute, endMinute: shift.endMinute }, [shift.id]);
  const label = await shiftLabel(shift.id);
  const requester = await userIdOfAccess(req.requesterAccessId);
  const taker = await userIdOfAccess(accessId);
  if (await approvalRequired(ctx.restaurantId)) {
    await db.request.update({ where: { id: req.id }, data: { status: "PENDING", takerAccessId: accessId } });
    await notifyManagers(ctx.restaurantId, await requestSectionIds(req), `${taker.name} veut remplacer ${requester.name} : ${label}. À approuver.`);
    await notify([requester.userId], `${taker.name} veut prendre votre quart (${label}). En attente du gérant.`, "/app/demandes", "REQUESTS");
    return { approved: false };
  }
  await applyTake(req, accessId);
  await notify([requester.userId], `${taker.name} a pris votre quart : ${label}.`, "/app/demandes", "REQUESTS");
  return { approved: true };
}

/** Un employé demande un quart à combler publié, pour un poste qu'il occupe. */
export async function claimOpenShift(ctx: RestaurantContext, shiftId: string) {
  const accessId = requireAccess(ctx);
  const shift = await db.shift.findFirst({
    where: { id: shiftId, restaurantId: ctx.restaurantId, accessId: null, status: "PUBLISHED" },
    include: { position: true },
  });
  if (!shift) throw new ValidationError("Ce quart n'est plus à combler.");
  if (!(await hasPosition(accessId, shift.positionId))) throw new ForbiddenError("Ce quart est pour un poste que vous n'occupez pas.");
  const already = await db.request.findFirst({ where: { shiftId, type: "CLAIM", status: "PENDING", requesterAccessId: accessId } });
  if (already) throw new ValidationError("Vous avez déjà demandé ce quart.");
  await assertCanWork(ctx.restaurantId, accessId, { date: toDateStr(shift.date), startMinute: shift.startMinute, endMinute: shift.endMinute }, [shift.id]);
  const me = await userIdOfAccess(accessId);
  const label = await shiftLabel(shift.id);
  if (await approvalRequired(ctx.restaurantId)) {
    const req = await db.request.create({
      data: { restaurantId: ctx.restaurantId, type: "CLAIM", status: "PENDING", requesterAccessId: accessId, takerAccessId: accessId, shiftId },
    });
    await notifyManagers(ctx.restaurantId, [shift.position.sectionId], `${me.name} veut prendre un quart à combler : ${label}.`);
    return { approved: false, request: req };
  }
  const req = await db.request.create({
    data: { restaurantId: ctx.restaurantId, type: "CLAIM", status: "APPROVED", requesterAccessId: accessId, takerAccessId: accessId, shiftId, decidedAt: new Date() },
  });
  await db.shift.update({ where: { id: shiftId }, data: { accessId } });
  await notifyManagers(ctx.restaurantId, [shift.position.sectionId], `${me.name} a pris un quart à combler : ${label}.`);
  return { approved: true, request: req };
}

// --- Échanges ---

export async function proposeSwap(ctx: RestaurantContext, myShiftId: string, theirShiftId: string) {
  const accessId = requireAccess(ctx);
  const mine = await ownFutureShift(ctx, myShiftId);
  const theirs = await db.shift.findFirst({
    where: { id: theirShiftId, restaurantId: ctx.restaurantId, status: "PUBLISHED", accessId: { not: null } },
  });
  if (!theirs || theirs.accessId === accessId) throw new ValidationError("Choisissez le quart d'un collègue.");
  if (await openRequestForShift(mine.id)) throw new ValidationError("Une demande est déjà en cours pour votre quart.");
  const req = await db.request.create({
    data: {
      restaurantId: ctx.restaurantId,
      type: "SWAP",
      status: "OPEN",
      requesterAccessId: accessId,
      takerAccessId: theirs.accessId,
      shiftId: mine.id,
      targetShiftId: theirs.id,
    },
  });
  const me = await userIdOfAccess(accessId);
  const colleague = await userIdOfAccess(theirs.accessId!);
  await notify([colleague.userId], `${me.name} propose d'échanger son quart (${await shiftLabel(mine.id)}) contre le vôtre (${await shiftLabel(theirs.id)}).`, "/app/demandes", "REQUESTS");
  return req;
}

async function applySwap(req: Request) {
  const [a, b] = await Promise.all([
    db.shift.findUniqueOrThrow({ where: { id: req.shiftId! } }),
    db.shift.findUniqueOrThrow({ where: { id: req.targetShiftId! } }),
  ]);
  if (a.accessId !== req.requesterAccessId || b.accessId !== req.takerAccessId) {
    throw new ValidationError("Les quarts ont changé depuis la demande. Refaites l'échange.");
  }
  await assertCanWork(req.restaurantId, req.requesterAccessId, { date: toDateStr(b.date), startMinute: b.startMinute, endMinute: b.endMinute }, [a.id, b.id]);
  await assertCanWork(req.restaurantId, req.takerAccessId!, { date: toDateStr(a.date), startMinute: a.startMinute, endMinute: a.endMinute }, [a.id, b.id]);
  await db.$transaction([
    db.shift.update({ where: { id: a.id }, data: { accessId: req.takerAccessId } }),
    db.shift.update({ where: { id: b.id }, data: { accessId: req.requesterAccessId } }),
    db.request.update({ where: { id: req.id }, data: { status: "APPROVED", decidedAt: new Date() } }),
  ]);
}

/** Le collègue accepte l'échange. */
export async function acceptSwap(ctx: RestaurantContext, requestId: string) {
  const accessId = requireAccess(ctx);
  const req = await db.request.findFirst({ where: { id: requestId, restaurantId: ctx.restaurantId, type: "SWAP", status: "OPEN", takerAccessId: accessId } });
  if (!req) throw new ValidationError("Cet échange n'est plus offert.");
  const requester = await userIdOfAccess(req.requesterAccessId);
  const me = await userIdOfAccess(accessId);
  if (await approvalRequired(ctx.restaurantId)) {
    await db.request.update({ where: { id: req.id }, data: { status: "PENDING" } });
    await notifyManagers(ctx.restaurantId, await requestSectionIds(req), `Échange à approuver entre ${requester.name} et ${me.name}.`);
    await notify([requester.userId], `${me.name} accepte l'échange. En attente du gérant.`, "/app/demandes", "REQUESTS");
    return { approved: false };
  }
  await applySwap(req);
  await notify([requester.userId], `${me.name} a accepté l'échange de quarts.`, "/app/demandes", "REQUESTS");
  return { approved: true };
}

// --- Décisions du gérant ---

export async function decideRequest(ctx: RestaurantContext, requestId: string, approve: boolean) {
  const req = await db.request.findFirst({ where: { id: requestId, restaurantId: ctx.restaurantId, status: "PENDING" } });
  if (!req) throw new ValidationError("Cette demande n'est plus en attente.");
  if (!canDecide(ctx, await requestSectionIds(req))) throw new ForbiddenError("Vous ne gérez pas la section de cette demande.");
  const requester = await userIdOfAccess(req.requesterAccessId);
  const word = approve ? "acceptée" : "refusée";
  if (!approve) {
    await db.request.update({ where: { id: req.id }, data: { status: "REFUSED", decidedById: ctx.userId, decidedAt: new Date() } });
  } else if (req.type === "REPLACEMENT" || req.type === "CLAIM") {
    const shift = await db.shift.findUniqueOrThrow({ where: { id: req.shiftId! } });
    const expectedHolder = req.type === "REPLACEMENT" ? req.requesterAccessId : null;
    if (shift.accessId !== expectedHolder) throw new ValidationError("Ce quart a changé depuis la demande.");
    await assertCanWork(ctx.restaurantId, req.takerAccessId!, { date: toDateStr(shift.date), startMinute: shift.startMinute, endMinute: shift.endMinute }, [shift.id]);
    await applyTake(req, req.takerAccessId!);
    await db.request.update({ where: { id: req.id }, data: { decidedById: ctx.userId } });
    if (req.type === "CLAIM") {
      // Les autres demandes pour ce même quart ne tiennent plus.
      await db.request.updateMany({ where: { shiftId: shift.id, type: "CLAIM", status: "PENDING", id: { not: req.id } }, data: { status: "REFUSED", decidedAt: new Date() } });
    }
  } else if (req.type === "SWAP") {
    await applySwap(req);
    await db.request.update({ where: { id: req.id }, data: { decidedById: ctx.userId } });
  } else {
    await db.request.update({ where: { id: req.id }, data: { status: "APPROVED", decidedById: ctx.userId, decidedAt: new Date() } });
  }
  const others = req.takerAccessId && req.takerAccessId !== req.requesterAccessId ? [(await userIdOfAccess(req.takerAccessId)).userId] : [];
  await notify([requester.userId, ...others], `Votre demande (${REQUEST_LABEL[req.type].toLowerCase()}) a été ${word}.`, "/app/demandes", "REQUESTS");
  await audit(ctx, approve ? "request.approve" : "request.refuse", `a ${approve ? "accepté" : "refusé"} la demande de ${requester.name} (${REQUEST_LABEL[req.type].toLowerCase()})`, { requestId: req.id, type: req.type });
}

export async function cancelRequest(ctx: RestaurantContext, requestId: string) {
  const accessId = requireAccess(ctx);
  const res = await db.request.updateMany({
    where: { id: requestId, requesterAccessId: accessId, status: { in: ["OPEN", "PENDING"] } },
    data: { status: "CANCELLED" },
  });
  if (res.count === 0) throw new ValidationError("Cette demande ne peut plus être annulée.");
}

// --- Listes ---

const include = {
  shift: { include: { position: true } },
  targetShift: { include: { position: true } },
  requester: { include: { membership: { include: { user: true } } } },
  taker: { include: { membership: { include: { user: true } } } },
} as const;

type LoadedRequest = Awaited<ReturnType<typeof loadRequests>>[number];
async function loadRequests(where: Prisma.RequestWhereInput) {
  return db.request.findMany({ where, include, orderBy: { createdAt: "desc" }, take: 100 });
}

export function describeRequest(r: LoadedRequest) {
  const shift = r.shift ? `${r.shift.position.name}, ${formatDayLong(toDateStr(r.shift.date))}, ${formatShiftTime(r.shift.startMinute, r.shift.endMinute)}` : null;
  const target = r.targetShift ? `${r.targetShift.position.name}, ${formatDayLong(toDateStr(r.targetShift.date))}, ${formatShiftTime(r.targetShift.startMinute, r.targetShift.endMinute)}` : null;
  const dates = r.startDate && r.endDate
    ? toDateStr(r.startDate) === toDateStr(r.endDate)
      ? formatDayLong(toDateStr(r.startDate))
      : `du ${formatDayLong(toDateStr(r.startDate))} au ${formatDayLong(toDateStr(r.endDate))}`
    : null;
  return {
    id: r.id,
    type: r.type,
    label: REQUEST_LABEL[r.type],
    status: r.status,
    requester: r.requester.membership.user.name,
    requesterAccessId: r.requesterAccessId,
    taker: r.taker?.membership.user.name ?? null,
    takerAccessId: r.takerAccessId,
    what: r.type === "SWAP" ? `${shift} ↔ ${target}` : shift ?? dates ?? "",
    reason: r.reason,
    createdAt: r.createdAt,
  };
}

export async function listMyRequests(ctx: RestaurantContext) {
  const accessId = requireAccess(ctx);
  return (await loadRequests({ restaurantId: ctx.restaurantId, OR: [{ requesterAccessId: accessId }, { takerAccessId: accessId }] })).map(describeRequest);
}

/** Ce qu'un employé peut prendre : remplacements offerts, quarts à combler publiés, échanges qu'on lui propose. */
export async function listOffersFor(ctx: RestaurantContext) {
  const accessId = requireAccess(ctx);
  const restaurant = await db.restaurant.findUniqueOrThrow({ where: { id: ctx.restaurantId } });
  const today = toDate(todayIn(restaurant.timezone));
  const myPositions = (await db.employeePosition.findMany({ where: { accessId } })).map((p) => p.positionId);
  const [replacements, swaps, openShifts, myClaims] = await Promise.all([
    loadRequests({
      restaurantId: ctx.restaurantId,
      type: "REPLACEMENT",
      status: "OPEN",
      requesterAccessId: { not: accessId },
      shift: { positionId: { in: myPositions }, date: { gte: today } },
    }),
    loadRequests({ restaurantId: ctx.restaurantId, type: "SWAP", status: "OPEN", takerAccessId: accessId }),
    db.shift.findMany({
      where: { restaurantId: ctx.restaurantId, status: "PUBLISHED", accessId: null, positionId: { in: myPositions }, date: { gte: today } },
      include: { position: true },
      orderBy: [{ date: "asc" }, { startMinute: "asc" }],
    }),
    db.request.findMany({ where: { requesterAccessId: accessId, type: "CLAIM", status: "PENDING" }, select: { shiftId: true } }),
  ]);
  const claimed = new Set(myClaims.map((c) => c.shiftId));
  return {
    replacements: replacements.map(describeRequest),
    swaps: swaps.map(describeRequest),
    openShifts: openShifts.map((s) => ({
      id: s.id,
      what: `${s.position.name}, ${formatDayLong(toDateStr(s.date))}, ${formatShiftTime(s.startMinute, s.endMinute)}`,
      alreadyAsked: claimed.has(s.id),
    })),
  };
}

export async function listForManager(ctx: RestaurantContext) {
  const all = await loadRequests({ restaurantId: ctx.restaurantId, status: { in: ["PENDING", "OPEN", "APPROVED", "REFUSED"] } });
  const rows = [];
  for (const r of all) {
    const sections = await requestSectionIds(r);
    if (!canDecide(ctx, sections)) continue;
    rows.push({ ...describeRequest(r), canDecide: r.status === "PENDING" });
  }
  return rows;
}
