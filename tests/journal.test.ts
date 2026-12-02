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
