import { describe, expect, it } from "vitest";
import { listAudit } from "@/lib/audit";
import { exportRestaurant, teamCsv, toCsv } from "@/lib/backup";
import { ForbiddenError } from "@/lib/permissions";
import { listTeam, updateTeamMember } from "@/lib/restaurants";
import { createShift, deleteShift, publishWeek } from "@/lib/schedule";
import { addDays, weekStart } from "@/lib/time";
import { inviteAndAccept, sectionByName, setupOwner } from "./helpers";

const MONDAY = weekStart(addDays(new Date().toISOString().slice(0, 10), 14), 1);

async function setup() {
  const base = await setupOwner();
  const salle = await sectionByName(base.restaurant.id, "Salle");
  const serveur = salle.positions.find((p) => p.name === "Serveur")!;
  const gerant = await inviteAndAccept(base.ownerCtx, { name: "Sophie", email: "sophie@test.ca", role: "MANAGER" });
  const julie = await inviteAndAccept(base.ownerCtx, { name: "Julie", email: "julie@test.ca", role: "EMPLOYEE", positionIds: [serveur.id], hourlyRateCents: 1650 });
  return { ...base, serveur, gerant, julie };
}

describe("journal du propriétaire", () => {
  it("note les actions du gérant, lisibles, et seul le propriétaire le consulte", async () => {
    const t = await setup();
    const s = await createShift(t.gerant, { date: MONDAY, positionId: t.serveur.id, startMinute: 960, endMinute: null, accessId: t.julie.accessId });
    await publishWeek(t.gerant, MONDAY);
    await deleteShift(t.gerant, s.id);
    const log = await listAudit(t.ownerCtx, { actorUserId: t.gerant.userId });
    expect(log.map((e) => e.action)).toEqual(["shift.delete", "week.publish", "shift.create"]);
    expect(log[0].actorName).toBe("Sophie");
    expect(log[0].summary).toContain("a supprimé un quart : Serveur");
    expect(log[0].summary).toContain("(Julie)");
    expect(log[0].details).toMatchObject({ accessId: t.julie.accessId, startMinute: 960 });
    await expect(listAudit(t.gerant)).rejects.toThrow(ForbiddenError);
  });

  it("un employé retiré reste dans l'équipe et peut être réactivé", async () => {
    const t = await setup();
    await updateTeamMember(t.gerant, t.julie.accessId!, { active: false });
    let julie = (await listTeam(t.ownerCtx)).find((m) => m.name === "Julie")!;
    expect(julie).toMatchObject({ active: false, hourlyRateCents: 1650 });
    expect(julie.positions.map((p) => p.name)).toEqual(["Serveur"]);
    await updateTeamMember(t.ownerCtx, t.julie.accessId!, { active: true });
    julie = (await listTeam(t.ownerCtx)).find((m) => m.name === "Julie")!;
    expect(julie.active).toBe(true);
    const log = await listAudit(t.ownerCtx);
    expect(log[1]).toMatchObject({ action: "team.deactivate", actorName: "Sophie", summary: "a retiré Julie de l'équipe" });
    expect(log[0]).toMatchObject({ action: "team.update", actorName: "Mathieu", summary: "a réactivé Julie" });
  });

  it("la copie contient l'équipe et l'horaire, sans mots de passe, et seulement pour le propriétaire", async () => {
    const t = await setup();
    await createShift(t.gerant, { date: MONDAY, positionId: t.serveur.id, startMinute: 600, endMinute: 900, accessId: t.julie.accessId });
    const data = await exportRestaurant(t.ownerCtx);
    expect(data.team.map((m) => m.name).sort()).toEqual(["Julie", "Sophie"]);
    expect(data.shifts).toHaveLength(1);
    expect(data.journal.length).toBeGreaterThan(0);
    const raw = JSON.stringify(data);
    expect(raw).not.toMatch(/passwordHash|tokenHash/);
    expect(teamCsv(data)).toContain("Julie,julie@test.ca,,Employé,Serveur,16.50,Actif");
    await expect(exportRestaurant(t.gerant)).rejects.toThrow(ForbiddenError);
  });

  it("neutralise les formules dans le CSV", () => {
    expect(toCsv([["=HYPERLINK(1)", "a,b"]])).toBe("﻿'=HYPERLINK(1),\"a,b\"\r\n");
  });
});

describe("corriger une fiche", () => {
  it("corrige une invitation mal adressée : nouveau lien à la bonne adresse, l'ancien ne marche plus", async () => {
    const { createInvitation, listPendingInvitations, updateInvitation, acceptInvitation, cancelInvitation } = await import("@/lib/invitations");
    const { outbox } = await import("@/lib/messaging");
    const t = await setup();
    const { invitation, url } = await createInvitation(t.gerant, { name: "Marc", email: "marc@tset.ca", role: "EMPLOYEE", positionIds: [t.serveur.id] });
    const fixed = await updateInvitation(t.gerant, invitation.id, { name: "Marc-André", email: "marc@test.ca" });
    expect(outbox.emails.at(-1)?.to).toBe("marc@test.ca");
    await expect(acceptInvitation(url.split("/invitation/")[1], { password: "motdepasse1" })).rejects.toThrow();
    const pending = await listPendingInvitations(t.gerant);
    expect(pending.map((p) => [p.name, p.email, p.positionIds])).toEqual([["Marc-André", "marc@test.ca", [t.serveur.id]]]);
    await cancelInvitation(t.gerant, fixed.invitation.id);
    expect(await listPendingInvitations(t.gerant)).toHaveLength(0);
  });

  it("le gérant corrige le courriel d'un employé; l'ancienne adresse est avertie", async () => {
    const { updateMemberContact } = await import("@/lib/restaurants");
    const { outbox } = await import("@/lib/messaging");
    const t = await setup();
    await updateMemberContact(t.gerant, t.julie.accessId!, { name: "Julie Roy", email: "julie.roy@test.ca", phone: "514 555-1234" });
    const julie = (await listTeam(t.ownerCtx)).find((m) => m.accessId === t.julie.accessId)!;
    expect(julie).toMatchObject({ name: "Julie Roy", email: "julie.roy@test.ca", phone: "+15145551234" });
    expect(outbox.emails.at(-1)?.to).toBe("julie@test.ca");
    // Un gérant ne change pas les coordonnées d'un autre gérant; le propriétaire, oui.
    const autre = await inviteAndAccept(t.ownerCtx, { name: "Paul", email: "paul@test.ca", role: "MANAGER" });
    await expect(updateMemberContact(t.gerant, autre.accessId!, { name: "Paul", email: "moi@test.ca" })).rejects.toThrow(ForbiddenError);
    await updateMemberContact(t.ownerCtx, autre.accessId!, { name: "Paul B", email: "paul@test.ca" });
    await expect(updateMemberContact(t.ownerCtx, t.julie.accessId!, { name: "Julie", email: "paul@test.ca" })).rejects.toThrow(/déjà utilisé/);
  });
});

describe("retour en arrière", () => {
  it("remet l'horaire, l'équipe et les postes comme dans la copie de nuit, et le retour s'annule", async () => {
    const { runNightlySnapshots, listSnapshots, restoreSnapshot } = await import("@/lib/snapshots");
    const { createPosition, updateSection } = await import("@/lib/restaurants");
    const { db } = await import("@/lib/db");
    const t = await setup();
    const keep = await createShift(t.ownerCtx, { date: MONDAY, positionId: t.serveur.id, startMinute: 960, endMinute: null, accessId: t.julie.accessId });
    expect(await runNightlySnapshots()).toBe(1);
    expect(await runNightlySnapshots()).toBe(0); // une seule par jour

    // Le gérant défait tout.
    await deleteShift(t.gerant, keep.id);
    const extra = await createShift(t.gerant, { date: MONDAY, positionId: t.serveur.id, startMinute: 600, endMinute: 900 });
    await updateTeamMember(t.gerant, t.julie.accessId!, { active: false, hourlyRateCents: 100 });
    const salle = await sectionByName(t.restaurant.id, "Salle");
    await updateSection(t.gerant, salle.id, { name: "Terrasse" });
    await createPosition(t.gerant, { sectionId: salle.id, name: "Sommelier" });
    const nouveau = await inviteAndAccept(t.gerant, { name: "Nouveau", email: "nouveau@test.ca", role: "EMPLOYEE", positionIds: [t.serveur.id] });

    const [nuit] = await listSnapshots(t.ownerCtx);
    await expect(restoreSnapshot(t.gerant, nuit.id)).rejects.toThrow(ForbiddenError);
    await restoreSnapshot(t.ownerCtx, nuit.id);

    const shifts = await db.shift.findMany({ where: { restaurantId: t.restaurant.id } });
    expect(shifts.map((s) => [s.id, s.accessId])).toEqual([[keep.id, t.julie.accessId]]);
    expect(shifts.find((s) => s.id === extra.id)).toBeUndefined();
    const team = await listTeam(t.ownerCtx);
    expect(team.find((m) => m.name === "Julie")).toMatchObject({ active: true, hourlyRateCents: 1650 });
    expect(team.find((m) => m.accessId === nouveau.accessId)?.active).toBe(false);
    expect((await db.section.findUniqueOrThrow({ where: { id: salle.id } })).name).toBe("Salle");
    expect(await db.position.findFirst({ where: { restaurantId: t.restaurant.id, name: "Sommelier" } })).toBeNull();
    expect((await listAudit(t.ownerCtx))[0].action).toBe("backup.restore");

    // Annuler le retour : la copie « avant-retour » contient l'état défait.
    const avant = (await listSnapshots(t.ownerCtx)).find((s) => s.kind === "avant-retour")!;
    await restoreSnapshot(t.ownerCtx, avant.id);
    expect((await db.shift.findMany({ where: { restaurantId: t.restaurant.id } })).map((s) => s.id)).toEqual([extra.id]);
    expect((await db.section.findUniqueOrThrow({ where: { id: salle.id } })).name).toBe("Terrasse");
  });
});
