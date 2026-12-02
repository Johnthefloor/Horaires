import { describe, expect, it } from "vitest";
import { listConversations, openDirect, readConversation, sendMessage, unreadMessagesCount } from "@/lib/conversations";
import { db } from "@/lib/db";
import { outbox } from "@/lib/messaging";
import { getPrefs, notify, setPrefs } from "@/lib/notifications";
import { ForbiddenError } from "@/lib/permissions";
import { pushOutbox, saveSubscription } from "@/lib/push";
import { inviteAndAccept, sectionByName, setupOwner } from "./helpers";

async function team() {
  const base = await setupOwner();
  const { ownerCtx, restaurant } = base;
  const salle = await sectionByName(restaurant.id, "Salle");
  const cuisine = await sectionByName(restaurant.id, "Cuisine");
  const serveur = salle.positions.find((p) => p.name === "Serveur")!;
  const cuisinier = cuisine.positions.find((p) => p.name === "Cuisinier")!;
  const chef = await inviteAndAccept(ownerCtx, { name: "Chef", email: "chef@test.ca", role: "SECTION_LEAD", sectionIds: [cuisine.id] });
  const julie = await inviteAndAccept(ownerCtx, { name: "Julie", email: "julie@test.ca", role: "EMPLOYEE", positionIds: [serveur.id] });
  const antoine = await inviteAndAccept(ownerCtx, { name: "Antoine", email: "antoine@test.ca", role: "EMPLOYEE", positionIds: [cuisinier.id] });
  return { ...base, salle, cuisine, chef, julie, antoine };
}

describe("conversations", () => {
  it("échange privé entre un employé et le gérant, avec non lus", async () => {
    const { ownerCtx, owner, julie, restaurant } = await team();
    const conv = await openDirect(julie, owner.id);
    const again = await openDirect(ownerCtx, julie.userId);
    expect(again.id).toBe(conv.id);

    await sendMessage(julie.userId, conv.id, "  Je peux finir plus tôt samedi?  ");
    expect(await unreadMessagesCount(owner.id, [restaurant.id])).toBe(1);
    expect(await unreadMessagesCount(julie.userId, [restaurant.id])).toBe(0);

    const read = await readConversation(owner.id, conv.id);
    expect(read.title).toBe("Julie");
    expect(read.messages.map((m) => m.body)).toEqual(["Je peux finir plus tôt samedi?"]);
    expect(await unreadMessagesCount(owner.id, [restaurant.id])).toBe(0);
  });

  it("une conversation privée reste privée", async () => {
    const { owner, julie, antoine } = await team();
    const conv = await openDirect(julie, owner.id);
    await sendMessage(julie.userId, conv.id, "Salut");
    await expect(readConversation(antoine.userId, conv.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(sendMessage(antoine.userId, conv.id, "Allo")).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("groupes : toute l'équipe et une conversation par section", async () => {
    const { owner, julie, antoine, chef, restaurant } = await team();
    const forJulie = await listConversations(julie.userId, [restaurant.id]);
    const titles = forJulie.map((c) => c.title);
    expect(titles).toContain("Toute l'équipe");
    expect(titles).toContain("Salle");
    expect(titles).not.toContain("Cuisine");

    const cuisineConv = (await listConversations(chef.userId, [restaurant.id])).find((c) => c.title === "Cuisine")!;
    await sendMessage(chef.userId, cuisineConv.id, "Inventaire dimanche matin");
    expect(await unreadMessagesCount(antoine.userId, [restaurant.id])).toBe(1);
    expect(await unreadMessagesCount(owner.id, [restaurant.id])).toBe(1);
    expect(await unreadMessagesCount(julie.userId, [restaurant.id])).toBe(0);
    await expect(readConversation(julie.userId, cuisineConv.id)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("refuse un message vide et une personne d'un autre restaurant", async () => {
    const { julie, owner } = await team();
    const conv = await openDirect(julie, owner.id);
    await expect(sendMessage(julie.userId, conv.id, "   ")).rejects.toThrow("vide");
    const stranger = await db.user.create({ data: { name: "Inconnu", email: "x@test.ca" } });
    await expect(openDirect(julie, stranger.id)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("préférences d'avis", () => {
  it("messages : sur le cellulaire par défaut, pas de courriel, pas d'avis dans la liste", async () => {
    const { owner, julie } = await team();
    await saveSubscription(owner.id, { endpoint: "https://push.exemple/abc", keys: { p256dh: "k", auth: "a" } });
    outbox.emails.length = 0;
    const conv = await openDirect(julie, owner.id);
    await sendMessage(julie.userId, conv.id, "Allo");
    expect(pushOutbox.map((p) => p.userId)).toEqual([owner.id]);
    expect(pushOutbox[0].payload.url).toBe(`/app/messages/${conv.id}`);
    expect(outbox.emails).toHaveLength(0);
    expect(await db.notification.count({ where: { userId: owner.id } })).toBe(0);
  });

  it("chacun choisit courriel et cellulaire par catégorie", async () => {
    const { julie } = await team();
    await saveSubscription(julie.userId, { endpoint: "https://push.exemple/j", keys: { p256dh: "k", auth: "a" } });
    await setPrefs(julie.userId, [{ category: "SCHEDULE", email: false, push: false }]);
    const prefs = await getPrefs(julie.userId);
    expect(prefs.find((p) => p.category === "SCHEDULE")).toMatchObject({ email: false, push: false });
    expect(prefs.find((p) => p.category === "REQUESTS")).toMatchObject({ email: true, push: true });

    outbox.emails.length = 0;
    await notify([julie.userId], "Horaire publié", "/app/horaire", "SCHEDULE");
    expect(outbox.emails).toHaveLength(0);
    expect(pushOutbox).toHaveLength(0);
    expect(await db.notification.count({ where: { userId: julie.userId } })).toBe(1);

    await notify([julie.userId], "Demande acceptée", "/app/demandes", "REQUESTS");
    expect(outbox.emails.map((e) => e.to)).toEqual(["julie@test.ca"]);
    expect(pushOutbox).toHaveLength(1);
  });
});

import { parseSender } from "@/lib/messaging";
describe("parseSender", () => {
  it("sépare le nom et l'adresse", () => {
    expect(parseSender("Horaires Batiment B <horaire@batimentb.ca>")).toEqual({ name: "Horaires Batiment B", email: "horaire@batimentb.ca" });
    expect(parseSender("horaire@batimentb.ca")).toEqual({ email: "horaire@batimentb.ca" });
  });
});
