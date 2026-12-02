import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { outbox } from "@/lib/messaging";
import { requireRestaurantContext } from "@/lib/permissions";
import {
  acceptSwap,
  cancelRequest,
  claimOpenShift,
  decideRequest,
  declareSick,
  listForManager,
  listOffersFor,
  offerReplacement,
  proposeSwap,
  requestTimeOff,
  takeReplacement,
} from "@/lib/requests";
import { ValidationError, createRestaurant, updateRestaurantSettings } from "@/lib/restaurants";
import {
  applyTemplate,
  assignShift,
  copyWeek,
  createShift,
  getManagerWeek,
  myShifts,
  publishWeek,
  saveWeekAsTemplate,
  setWeeklyAvailability,
  teamWeek,
  updateShift,
} from "@/lib/schedule";
import { ForbiddenError } from "@/lib/permissions";
import { addDays, formatShiftTime, parseTime, shiftHours, weekStart } from "@/lib/time";
import { inviteAndAccept, sectionByName, setupOwner } from "./helpers";

// Une semaine dans le futur, pour que les quarts ne soient jamais « passés ».
const MONDAY = weekStart(addDays(new Date().toISOString().slice(0, 10), 14), 1);

async function team() {
  const base = await setupOwner();
  const { ownerCtx, restaurant } = base;
  const salle = await sectionByName(restaurant.id, "Salle");
  const cuisine = await sectionByName(restaurant.id, "Cuisine");
  const serveur = salle.positions.find((p) => p.name === "Serveur")!;
  const cuisinier = cuisine.positions.find((p) => p.name === "Cuisinier")!;
  const chef = await inviteAndAccept(ownerCtx, { name: "Chef", email: "chef@test.ca", role: "SECTION_LEAD", sectionIds: [cuisine.id] });
  const julie = await inviteAndAccept(ownerCtx, { name: "Julie", email: "julie@test.ca", role: "EMPLOYEE", positionIds: [serveur.id], hourlyRateCents: 1500 });
  const sam = await inviteAndAccept(ownerCtx, { name: "Sam", email: "sam@test.ca", role: "EMPLOYEE", positionIds: [serveur.id], hourlyRateCents: 1500 });
  const antoine = await inviteAndAccept(ownerCtx, { name: "Antoine", email: "antoine@test.ca", role: "EMPLOYEE", positionIds: [cuisinier.id], hourlyRateCents: 2100 });
  return { ...base, salle, cuisine, serveur, cuisinier, chef, julie, sam, antoine };
}

describe("heures", () => {
  it("formate et calcule les quarts, y compris « fermeture » et après minuit", () => {
    expect(parseTime("16:30", 15)).toBe(990);
    expect(() => parseTime("16:10", 15)).toThrow();
    expect(formatShiftTime(960, null)).toBe("16 h – fermeture");
    expect(formatShiftTime(600, 900, { endApprox: true })).toBe("10 h – env. 15 h");
    expect(formatShiftTime(960, null, { hideEnd: true })).toBe("dès 16 h");
    expect(shiftHours(960, null, 1380)).toBe(7);
    expect(shiftHours(1080, 120, 1380)).toBe(8); // 18 h à 2 h
  });
});

describe("grille du gérant", () => {
  it("crée, place et publie; les employés ne voient que le publié", async () => {
    const t = await team();
    const s = await createShift(t.ownerCtx, { date: MONDAY, positionId: t.serveur.id, startMinute: 960, endMinute: null });
    await assignShift(t.ownerCtx, s.id, t.julie.accessId);
    expect(await myShifts(t.julie.userId, MONDAY)).toHaveLength(0);
    const res = await publishWeek(t.ownerCtx, MONDAY);
    expect(res).toEqual({ published: 1, notified: 1 });
    const mine = await myShifts(t.julie.userId, MONDAY);
    expect(mine[0]).toMatchObject({ position: "Serveur", time: "16 h – fermeture", hours: 7 });
    expect(await db.notification.count({ where: { userId: t.julie.userId } })).toBe(1);
  });

  it("refuse un employé déjà placé au même moment, même dans un autre restaurant", async () => {
    const t = await team();
    const r2 = await createRestaurant(t.owner.id, t.org.id, "Sève et Boucane");
    const ctx2 = await requireRestaurantContext(t.owner.id, r2.id);
    const serveur2 = (await sectionByName(r2.id, "Salle")).positions[0];
    const { acceptInvitation, createInvitation } = await import("@/lib/invitations");
    const { url } = await createInvitation(ctx2, { name: "Julie", email: "julie@test.ca", role: "EMPLOYEE", positionIds: [serveur2.id] });
    await acceptInvitation(url.split("/invitation/")[1], { existingUserId: t.julie.userId });
    const julie2 = await requireRestaurantContext(t.julie.userId, r2.id);

    await createShift(t.ownerCtx, { date: MONDAY, positionId: t.serveur.id, startMinute: 960, endMinute: null, accessId: t.julie.accessId });
    await expect(
      createShift(ctx2, { date: MONDAY, positionId: serveur2.id, startMinute: 1080, endMinute: 1320, accessId: julie2.accessId }),
    ).rejects.toThrow(/Bâtiment B/);
    // Un quart le matin ne chevauche pas.
    await expect(createShift(ctx2, { date: MONDAY, positionId: serveur2.id, startMinute: 600, endMinute: 900, accessId: julie2.accessId })).resolves.toBeTruthy();
    // La grille de Bâtiment B montre ce quart ailleurs.
    const week = await getManagerWeek(t.ownerCtx, MONDAY);
    expect(week.employees.find((e) => e.name === "Julie")?.elsewhere[0].label).toContain("Sève et Boucane");
  });

  it("respecte le pas des heures du restaurant", async () => {
    const t = await team();
    await updateRestaurantSettings(t.ownerCtx, { timeStepMinutes: 15 });
    await expect(createShift(t.ownerCtx, { date: MONDAY, positionId: t.serveur.id, startMinute: 965, endMinute: null })).rejects.toBeInstanceOf(ValidationError);
    await updateRestaurantSettings(t.ownerCtx, { timeStepMinutes: 5 });
    await expect(createShift(t.ownerCtx, { date: MONDAY, positionId: t.serveur.id, startMinute: 965, endMinute: null })).resolves.toBeTruthy();
  });

  it("le chef ne voit et ne publie que la cuisine", async () => {
    const t = await team();
    await createShift(t.ownerCtx, { date: MONDAY, positionId: t.serveur.id, startMinute: 960, endMinute: null, accessId: t.julie.accessId });
    await createShift(t.chef, { date: MONDAY, positionId: t.cuisinier.id, startMinute: 900, endMinute: null, accessId: t.antoine.accessId });
    await expect(createShift(t.chef, { date: MONDAY, positionId: t.serveur.id, startMinute: 960, endMinute: null })).rejects.toBeInstanceOf(ForbiddenError);
    const week = await getManagerWeek(t.chef, MONDAY);
    expect(week.shifts).toHaveLength(1);
    expect(week.employees.map((e) => e.name)).toEqual(["Antoine"]);
    expect(week.employees[0].hourlyRateCents).toBe(2100);
    expect(await publishWeek(t.chef, MONDAY)).toMatchObject({ published: 1 });
    expect(await db.shift.count({ where: { status: "DRAFT" } })).toBe(1); // la salle reste en brouillon
  });

  it("montre les disponibilités de la semaine type", async () => {
    const t = await team();
    const weekday = new Date(`${MONDAY}T00:00:00Z`).getUTCDay();
    await setWeeklyAvailability(t.julie.userId, [{ weekday, day: false, evening: true }]);
    const week = await getManagerWeek(t.ownerCtx, MONDAY);
    expect(week.employees.find((e) => e.name === "Julie")?.availability[0]).toMatchObject({ day: false, evening: true });
  });

  it("copie la semaine passée et applique un gabarit, en brouillon", async () => {
    const t = await team();
    await createShift(t.ownerCtx, { date: MONDAY, positionId: t.serveur.id, startMinute: 960, endMinute: null, accessId: t.julie.accessId, tags: ["First cut"] });
    await createShift(t.ownerCtx, { date: addDays(MONDAY, 4), positionId: t.serveur.id, startMinute: 1020, endMinute: null });
    await publishWeek(t.ownerCtx, MONDAY);

    const next = addDays(MONDAY, 7);
    expect(await copyWeek(t.ownerCtx, MONDAY, next, true)).toEqual({ created: 2, skippedPeople: 0 });
    const copied = await db.shift.findMany({ where: { date: { gte: new Date(`${next}T00:00:00Z`) } }, orderBy: { startMinute: "asc" } });
    expect(copied.map((c) => c.status)).toEqual(["DRAFT", "DRAFT"]);
    expect(copied[0]).toMatchObject({ accessId: t.julie.accessId, tags: ["first cut"] });
    await expect(copyWeek(t.ownerCtx, MONDAY, next, true)).rejects.toBeInstanceOf(ValidationError);

    const tpl = await saveWeekAsTemplate(t.ownerCtx, MONDAY, "Semaine normale");
    const later = addDays(MONDAY, 14);
    expect(await applyTemplate(t.ownerCtx, tpl.id, later, false)).toEqual({ created: 2, skippedPeople: 0 });
    const applied = await db.shift.findMany({ where: { date: { gte: new Date(`${later}T00:00:00Z`) } } });
    expect(applied.every((s) => s.accessId === null)).toBe(true);
  });

  it("avertit l'employé quand un quart publié change", async () => {
    const t = await team();
    const s = await createShift(t.ownerCtx, { date: MONDAY, positionId: t.serveur.id, startMinute: 960, endMinute: null, accessId: t.julie.accessId });
    await publishWeek(t.ownerCtx, MONDAY);
    outbox.emails.length = 0;
    await updateShift(t.ownerCtx, s.id, { startMinute: 1020 });
    expect(outbox.emails.map((e) => e.to)).toEqual(["julie@test.ca"]);
    await assignShift(t.ownerCtx, s.id, t.sam.accessId);
    expect(outbox.emails.map((e) => e.to)).toEqual(["julie@test.ca", "julie@test.ca", "sam@test.ca"]);
  });
});

describe("vue de l'équipe", () => {
  it("cache l'heure de fin et limite à la section selon les réglages", async () => {
    const t = await team();
    await createShift(t.ownerCtx, { date: MONDAY, positionId: t.serveur.id, startMinute: 960, endMinute: 1320, accessId: t.julie.accessId });
    await createShift(t.ownerCtx, { date: MONDAY, positionId: t.cuisinier.id, startMinute: 900, endMinute: null, accessId: t.antoine.accessId });
    await publishWeek(t.ownerCtx, MONDAY);
    await updateRestaurantSettings(t.ownerCtx, { showEndTime: false, employeeVisibility: "SECTION" });

    const seenBySam = await teamWeek(t.sam, MONDAY);
    expect(seenBySam.days[0].shifts.map((s) => s.name)).toEqual(["Julie"]);
    expect(seenBySam.days[0].shifts[0].time).toBe("dès 16 h");

    await updateRestaurantSettings(t.ownerCtx, { employeeVisibility: "RESTAURANT" });
    expect((await teamWeek(t.sam, MONDAY)).days[0].shifts).toHaveLength(2);
    expect((await teamWeek(t.ownerCtx, MONDAY)).days[0].shifts.find((s) => s.name === "Julie")?.time).toBe("16 h – 22 h");
  });
});

describe("demandes", () => {
  async function published(t: Awaited<ReturnType<typeof team>>, accessId: string | null, day = 0) {
    const s = await createShift(t.ownerCtx, { date: addDays(MONDAY, day), positionId: t.serveur.id, startMinute: 960, endMinute: null, accessId });
    await publishWeek(t.ownerCtx, MONDAY);
    return s;
  }

  it("remplacement avec approbation du gérant (par défaut)", async () => {
    const t = await team();
    const s = await published(t, t.julie.accessId);
    const offer = await offerReplacement(t.julie, s.id);
    const offers = await listOffersFor(t.sam);
    expect(offers.replacements.map((r) => r.id)).toEqual([offer.id]);
    expect((await listOffersFor(t.antoine)).replacements).toHaveLength(0); // pas son poste

    expect(await takeReplacement(t.sam, offer.id)).toEqual({ approved: false });
    expect((await db.shift.findUniqueOrThrow({ where: { id: s.id } })).accessId).toBe(t.julie.accessId);
    await expect(decideRequest(t.chef, offer.id, true)).rejects.toBeInstanceOf(ForbiddenError);
    await decideRequest(t.ownerCtx, offer.id, true);
    expect((await db.shift.findUniqueOrThrow({ where: { id: s.id } })).accessId).toBe(t.sam.accessId);
  });

  it("remplacement direct quand le gérant a désactivé l'approbation", async () => {
    const t = await team();
    await updateRestaurantSettings(t.ownerCtx, { replacementApproval: false });
    const s = await published(t, t.julie.accessId);
    const offer = await offerReplacement(t.julie, s.id);
    expect(await takeReplacement(t.sam, offer.id)).toEqual({ approved: true });
    expect((await db.shift.findUniqueOrThrow({ where: { id: s.id } })).accessId).toBe(t.sam.accessId);
  });

  it("maladie : le quart devient à combler et le gérant est alerté", async () => {
    const t = await team();
    const s = await published(t, t.julie.accessId);
    await declareSick(t.julie, s.id, "Grippe");
    expect((await db.shift.findUniqueOrThrow({ where: { id: s.id } })).accessId).toBeNull();
    expect(await db.notification.count({ where: { userId: t.owner.id, text: { contains: "Maladie" } } })).toBe(1);
    const week = await getManagerWeek(t.ownerCtx, MONDAY);
    expect(week.employees.find((e) => e.name === "Julie")?.leaves[0]).toBe("Malade");
    // Sam peut prendre le quart à combler.
    const offers = await listOffersFor(t.sam);
    expect(offers.openShifts.map((o) => o.id)).toEqual([s.id]);
    const claim = await claimOpenShift(t.sam, s.id);
    expect(claim.approved).toBe(false);
    await decideRequest(t.ownerCtx, claim.request.id, true);
    expect((await db.shift.findUniqueOrThrow({ where: { id: s.id } })).accessId).toBe(t.sam.accessId);
  });

  it("échange entre deux serveurs, accepté par le collègue puis le gérant", async () => {
    const t = await team();
    const a = await published(t, t.julie.accessId, 0);
    const b = await published(t, t.sam.accessId, 1);
    const swap = await proposeSwap(t.julie, a.id, b.id);
    expect((await listOffersFor(t.sam)).swaps.map((x) => x.id)).toEqual([swap.id]);
    await acceptSwap(t.sam, swap.id);
    await decideRequest(t.ownerCtx, swap.id, true);
    expect((await db.shift.findUniqueOrThrow({ where: { id: a.id } })).accessId).toBe(t.sam.accessId);
    expect((await db.shift.findUniqueOrThrow({ where: { id: b.id } })).accessId).toBe(t.julie.accessId);
  });

  it("congé : approuvé par le gérant et affiché dans la grille", async () => {
    const t = await team();
    const req = await requestTimeOff(t.julie, { startDate: MONDAY, endDate: addDays(MONDAY, 2), reason: "Vacances" });
    expect((await listForManager(t.ownerCtx)).find((r) => r.id === req.id)?.canDecide).toBe(true);
    expect((await listForManager(t.chef)).find((r) => r.id === req.id)).toBeUndefined();
    await decideRequest(t.ownerCtx, req.id, true);
    const week = await getManagerWeek(t.ownerCtx, MONDAY);
    expect(week.employees.find((e) => e.name === "Julie")?.leaves.slice(0, 4)).toEqual(["Congé", "Congé", "Congé", null]);
  });

  it("l'employé annule sa propre demande, pas celle d'un autre", async () => {
    const t = await team();
    const req = await requestTimeOff(t.julie, { startDate: MONDAY, endDate: MONDAY });
    await expect(cancelRequest(t.sam, req.id)).rejects.toBeInstanceOf(ValidationError);
    await cancelRequest(t.julie, req.id);
    expect((await db.request.findUniqueOrThrow({ where: { id: req.id } })).status).toBe("CANCELLED");
  });
});
