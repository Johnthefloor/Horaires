import { describe, expect, it } from "vitest";
import { myYear, restaurantYear } from "@/lib/calendar";
import { ForbiddenError } from "@/lib/permissions";
import { decideRequest, requestTimeOff } from "@/lib/requests";
import { createShift, publishWeek } from "@/lib/schedule";
import { addDays, weekStart } from "@/lib/time";
import { inviteAndAccept, sectionByName, setupOwner } from "./helpers";

const MONDAY = weekStart(addDays(new Date().toISOString().slice(0, 10), 14), 1);
const YEAR = Number(MONDAY.slice(0, 4));

describe("calendrier annuel", () => {
  it("montre les quarts publiés et les congés de l'employé, et les heures du restaurant au gérant", async () => {
    const { ownerCtx, restaurant } = await setupOwner();
    const salle = await sectionByName(restaurant.id, "Salle");
    const serveur = salle.positions.find((p) => p.name === "Serveur")!;
    const julie = await inviteAndAccept(ownerCtx, { name: "Julie", email: "julie@test.ca", role: "EMPLOYEE", positionIds: [serveur.id] });

    await createShift(ownerCtx, { date: MONDAY, positionId: serveur.id, startMinute: 960, endMinute: 1380, accessId: julie.accessId });
    const draftDay = addDays(MONDAY, 1);
    await createShift(ownerCtx, { date: draftDay, positionId: serveur.id, startMinute: 600, endMinute: 900, accessId: julie.accessId });

    // Avant publication, rien pour l'employée.
    expect((await myYear(julie.userId, YEAR)).days[MONDAY]).toBeUndefined();
    await publishWeek(ownerCtx, MONDAY);
    const mine = await myYear(julie.userId, YEAR);
    expect(mine.days[MONDAY].label).toContain("Serveur");
    expect(mine.days[MONDAY].href).toBe(`/app/semaine/${restaurant.id}?semaine=${MONDAY}`);

    const off = addDays(MONDAY, 10);
    const req = await requestTimeOff(julie, { startDate: off, endDate: addDays(off, 1) });
    expect((await myYear(julie.userId, Number(off.slice(0, 4)))).days[off].mark).toBe("pending");
    await decideRequest(ownerCtx, req.id, true);
    expect((await myYear(julie.userId, Number(off.slice(0, 4)))).days[addDays(off, 1)].mark).toBe("leave");

    const cal = await restaurantYear(ownerCtx, YEAR);
    expect(cal.days[MONDAY]).toMatchObject({ level: 3, label: "1 quart, 7 h" });
    expect(cal.monthHours.reduce((a, b) => a + b, 0)).toBe(12);
    await expect(restaurantYear(julie, YEAR)).rejects.toBeInstanceOf(ForbiddenError);
  });
});
