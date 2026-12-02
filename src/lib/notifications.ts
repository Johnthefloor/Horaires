import type { NotificationCategory } from "@prisma/client";
import { db } from "./db";
import { appUrl } from "./invitations";
import { sendEmail } from "./messaging";
import { sendPush } from "./push";

export const CATEGORY_LABEL: Record<NotificationCategory, string> = {
  SCHEDULE: "Mon horaire (publication et changements)",
  REQUESTS: "Demandes (remplacements, échanges, congés)",
  MESSAGES: "Messages",
};

/** Par défaut : tout sur le cellulaire; courriel pour l'horaire et les demandes, pas pour chaque message. */
export const DEFAULT_PREFS: Record<NotificationCategory, { email: boolean; push: boolean }> = {
  SCHEDULE: { email: true, push: true },
  REQUESTS: { email: true, push: true },
  MESSAGES: { email: false, push: true },
};

export const CATEGORIES = Object.keys(DEFAULT_PREFS) as NotificationCategory[];

export async function getPrefs(userId: string) {
  const rows = await db.notificationPref.findMany({ where: { userId } });
  return CATEGORIES.map((category) => {
    const row = rows.find((r) => r.category === category);
    return { category, label: CATEGORY_LABEL[category], email: row?.email ?? DEFAULT_PREFS[category].email, push: row?.push ?? DEFAULT_PREFS[category].push };
  });
}

export async function setPrefs(userId: string, prefs: { category: NotificationCategory; email: boolean; push: boolean }[]) {
  await db.$transaction(
    prefs
      .filter((p) => CATEGORIES.includes(p.category))
      .map((p) =>
        db.notificationPref.upsert({
          where: { userId_category: { userId, category: p.category } },
          update: { email: p.email, push: p.push },
          create: { userId, category: p.category, email: p.email, push: p.push },
        }),
      ),
  );
}

/**
 * Avertit des personnes. L'avis dans l'app est toujours créé (sauf pour les messages, qui ont leur propre
 * compteur de non lus); le courriel et le cellulaire suivent les préférences de chaque personne.
 */
export async function notify(userIds: string[], text: string, link?: string, category: NotificationCategory = "SCHEDULE"): Promise<void> {
  const ids = [...new Set(userIds)];
  if (ids.length === 0) return;
  if (category !== "MESSAGES") {
    await db.notification.createMany({ data: ids.map((userId) => ({ userId, text, link, category })) });
  }
  const [users, prefs] = await Promise.all([
    db.user.findMany({ where: { id: { in: ids } }, select: { id: true, email: true } }),
    db.notificationPref.findMany({ where: { userId: { in: ids }, category } }),
  ]);
  const pref = (userId: string) => prefs.find((p) => p.userId === userId) ?? DEFAULT_PREFS[category];

  const pushTo = users.filter((u) => pref(u.id).push).map((u) => u.id);
  await sendPush(pushTo, { title: "Horaires", body: text, url: link });

  for (const u of users) {
    if (!u.email || !pref(u.id).email) continue;
    try {
      await sendEmail({ to: u.email, subject: "Horaires : " + text.slice(0, 70), text: link ? `${text}\n\n${appUrl()}${link}` : text });
    } catch (e) {
      console.error("Courriel non envoyé", e);
    }
  }
}

/** Utilisateurs qui gèrent une section donnée d'un restaurant (gérants, chefs de cette section, propriétaire). */
export async function sectionManagerUserIds(restaurantId: string, sectionId: string): Promise<string[]> {
  const restaurant = await db.restaurant.findUniqueOrThrow({ where: { id: restaurantId } });
  const [owners, access] = await Promise.all([
    db.membership.findMany({ where: { orgId: restaurant.orgId, role: "OWNER" }, select: { userId: true } }),
    db.restaurantAccess.findMany({
      where: {
        restaurantId,
        active: true,
        OR: [{ role: "MANAGER" }, { role: "SECTION_LEAD", managedSections: { some: { sectionId } } }],
      },
      select: { membership: { select: { userId: true } } },
    }),
  ]);
  return [...owners.map((o) => o.userId), ...access.map((a) => a.membership.userId)];
}

export async function listNotifications(userId: string, limit = 30) {
  return db.notification.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: limit });
}

export async function markAllRead(userId: string) {
  await db.notification.updateMany({ where: { userId, readAt: null }, data: { readAt: new Date() } });
}

export async function unreadCount(userId: string) {
  return db.notification.count({ where: { userId, readAt: null } });
}
