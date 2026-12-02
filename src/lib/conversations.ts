import type { Conversation } from "@prisma/client";
import { db } from "./db";
import { notify } from "./notifications";
import { ForbiddenError, type RestaurantContext } from "./permissions";
import { ValidationError } from "./restaurants";

const MAX_BODY = 2000;

/** Toutes les personnes d'un restaurant : employés actifs et propriétaires du groupe. */
export async function restaurantPeople(restaurantId: string) {
  const restaurant = await db.restaurant.findUniqueOrThrow({ where: { id: restaurantId } });
  const [owners, access] = await Promise.all([
    db.membership.findMany({ where: { orgId: restaurant.orgId, role: "OWNER" }, include: { user: true } }),
    db.restaurantAccess.findMany({
      where: { restaurantId, active: true },
      include: { membership: { include: { user: true } }, positions: { include: { position: true } }, managedSections: true },
    }),
  ]);
  const people = new Map<string, { userId: string; name: string; role: string; sectionIds: Set<string>; manager: boolean }>();
  for (const o of owners) people.set(o.userId, { userId: o.userId, name: o.user.name, role: "Propriétaire", sectionIds: new Set(), manager: true });
  for (const a of access) {
    const existing = people.get(a.membership.userId);
    const sectionIds = new Set([...a.positions.map((p) => p.position.sectionId), ...a.managedSections.map((m) => m.sectionId)]);
    const role = a.role === "MANAGER" ? "Gérant" : a.role === "SECTION_LEAD" ? "Responsable" : a.positions.map((p) => p.position.name).join(", ") || "Employé";
    if (existing) existing.sectionIds = sectionIds;
    else people.set(a.membership.userId, { userId: a.membership.userId, name: a.membership.user.name, role, sectionIds, manager: a.role === "MANAGER" });
  }
  return [...people.values()].sort((a, b) => a.name.localeCompare(b.name, "fr"));
}

/** Les participants d'une conversation, calculés pour les groupes (l'équipe change avec le temps). */
type People = Awaited<ReturnType<typeof restaurantPeople>>;

async function participantIds(conv: Conversation, cache?: Map<string, People>): Promise<string[]> {
  if (conv.kind === "DIRECT") {
    return (await db.conversationMember.findMany({ where: { conversationId: conv.id }, select: { userId: true } })).map((m) => m.userId);
  }
  let people = cache?.get(conv.restaurantId);
  if (!people) {
    people = await restaurantPeople(conv.restaurantId);
    cache?.set(conv.restaurantId, people);
  }
  if (conv.kind === "TEAM") return people.map((p) => p.userId);
  return people.filter((p) => p.manager || p.sectionIds.has(conv.sectionId!)).map((p) => p.userId);
}

async function loadForUser(userId: string, conversationId: string) {
  const conv = await db.conversation.findUnique({ where: { id: conversationId } });
  if (!conv || !(await participantIds(conv)).includes(userId)) throw new ForbiddenError("Cette conversation n'existe pas ou vous n'y avez pas accès.");
  return conv;
}

/** Crée au besoin la conversation de l'équipe et celle de chaque section. */
async function ensureGroups(restaurantId: string) {
  const sections = await db.section.findMany({ where: { restaurantId } });
  const wanted = [
    { key: `team:${restaurantId}`, kind: "TEAM" as const, sectionId: null, title: "Toute l'équipe" },
    ...sections.map((s) => ({ key: `section:${s.id}`, kind: "SECTION" as const, sectionId: s.id, title: s.name })),
  ];
  const existing = new Set((await db.conversation.findMany({ where: { key: { in: wanted.map((w) => w.key) } }, select: { key: true } })).map((c) => c.key));
  const missing = wanted.filter((w) => !existing.has(w.key));
  if (missing.length) await db.conversation.createMany({ data: missing.map((w) => ({ ...w, restaurantId })), skipDuplicates: true });
  // Le nom de la section peut avoir changé.
  for (const s of sections) await db.conversation.updateMany({ where: { key: `section:${s.id}`, NOT: { title: s.name } }, data: { title: s.name } });
}

/** Ouvre (ou retrouve) la conversation entre l'utilisateur et une autre personne du restaurant. */
export async function openDirect(ctx: RestaurantContext, otherUserId: string) {
  if (otherUserId === ctx.userId) throw new ValidationError("Choisissez une autre personne.");
  const people = await restaurantPeople(ctx.restaurantId);
  if (!people.some((p) => p.userId === otherUserId)) throw new ForbiddenError("Cette personne ne fait pas partie du restaurant.");
  const [a, b] = [ctx.userId, otherUserId].sort();
  const key = `direct:${ctx.restaurantId}:${a}:${b}`;
  return db.conversation.upsert({
    where: { key },
    update: {},
    create: { key, kind: "DIRECT", restaurantId: ctx.restaurantId, members: { create: [{ userId: a }, { userId: b }] } },
  });
}

export async function sendMessage(userId: string, conversationId: string, body: string) {
  const text = body.trim();
  if (!text) throw new ValidationError("Le message est vide.");
  if (text.length > MAX_BODY) throw new ValidationError(`Le message dépasse ${MAX_BODY} caractères.`);
  const conv = await loadForUser(userId, conversationId);
  const now = new Date();
  const [message, author] = await Promise.all([
    db.message.create({ data: { conversationId, authorId: userId, body: text, createdAt: now } }),
    db.user.findUniqueOrThrow({ where: { id: userId }, select: { name: true } }),
    db.conversation.update({ where: { id: conversationId }, data: { lastMessageAt: now } }),
    db.conversationMember.upsert({
      where: { conversationId_userId: { conversationId, userId } },
      update: { lastReadAt: now },
      create: { conversationId, userId, lastReadAt: now },
    }),
  ]);
  const others = (await participantIds(conv)).filter((id) => id !== userId);
  const where = conv.kind === "DIRECT" ? "" : ` (${conv.title})`;
  const preview = text.length > 120 ? text.slice(0, 117) + "…" : text;
  await notify(others, `${author.name}${where} : ${preview}`, `/app/messages/${conversationId}`, "MESSAGES");
  return message;
}

/** Conversations de l'utilisateur dans tous ses restaurants, les plus récentes d'abord. */
export async function listConversations(userId: string, restaurantIds: string[]) {
  for (const rid of restaurantIds) await ensureGroups(rid);
  const convs = await db.conversation.findMany({
    where: { restaurantId: { in: restaurantIds } },
    include: {
      restaurant: { select: { name: true } },
      members: { include: { user: { select: { name: true } } } },
      messages: { orderBy: { createdAt: "desc" }, take: 1, include: { author: { select: { name: true } } } },
    },
    orderBy: { lastMessageAt: "desc" },
  });
  const rows = [];
  const cache = new Map<string, People>();
  for (const c of convs) {
    if (c.kind === "DIRECT" && !c.members.some((m) => m.userId === userId)) continue;
    if (c.kind === "SECTION" && !(await participantIds(c, cache)).includes(userId)) continue;
    if (c.kind === "DIRECT" && c.messages.length === 0) continue; // ouverte mais jamais utilisée
    const me = c.members.find((m) => m.userId === userId);
    const unread = await db.message.count({
      where: { conversationId: c.id, authorId: { not: userId }, ...(me?.lastReadAt ? { createdAt: { gt: me.lastReadAt } } : {}) },
    });
    const last = c.messages[0];
    rows.push({
      id: c.id,
      kind: c.kind,
      restaurantName: c.restaurant.name,
      title: c.kind === "DIRECT" ? c.members.find((m) => m.userId !== userId)?.user.name ?? "Conversation" : c.title ?? "Groupe",
      last: last ? { author: last.author.name, body: last.body, at: last.createdAt, mine: last.authorId === userId } : null,
      unread,
    });
  }
  return rows;
}

export async function unreadMessagesCount(userId: string, restaurantIds: string[]) {
  const rows = await listConversations(userId, restaurantIds);
  return rows.reduce((n, r) => n + r.unread, 0);
}

/** Ouvre une conversation : derniers messages, et la marque comme lue. */
export async function readConversation(userId: string, conversationId: string, limit = 200) {
  const conv = await loadForUser(userId, conversationId);
  const [messages, members, restaurant] = await Promise.all([
    db.message.findMany({
      where: { conversationId },
      orderBy: { createdAt: "desc" },
      take: limit,
      include: { author: { select: { name: true } } },
    }),
    db.conversationMember.findMany({ where: { conversationId }, include: { user: { select: { name: true } } } }),
    db.restaurant.findUniqueOrThrow({ where: { id: conv.restaurantId }, select: { name: true } }),
  ]);
  await db.conversationMember.upsert({
    where: { conversationId_userId: { conversationId, userId } },
    update: { lastReadAt: new Date() },
    create: { conversationId, userId, lastReadAt: new Date() },
  });
  const participants = conv.kind === "DIRECT" ? null : (await participantIds(conv)).length;
  return {
    id: conv.id,
    kind: conv.kind,
    restaurantId: conv.restaurantId,
    restaurantName: restaurant.name,
    title: conv.kind === "DIRECT" ? members.find((m) => m.userId !== userId)?.user.name ?? "Conversation" : conv.title ?? "Groupe",
    participants,
    messages: messages.reverse().map((m) => ({ id: m.id, author: m.author.name, body: m.body, at: m.createdAt, mine: m.authorId === userId })),
  };
}
