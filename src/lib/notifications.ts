import { db } from "./db";
import { appUrl } from "./invitations";
import { sendEmail } from "./messaging";

/**
 * Avertit des personnes : notification dans l'app, plus un courriel si elles en ont un.
 * Les préférences par personne et les notifications sur le cellulaire viendront ensuite.
 */
export async function notify(userIds: string[], text: string, link?: string): Promise<void> {
  const ids = [...new Set(userIds)];
  if (ids.length === 0) return;
  await db.notification.createMany({ data: ids.map((userId) => ({ userId, text, link })) });
  const users = await db.user.findMany({ where: { id: { in: ids }, email: { not: null } }, select: { email: true } });
  for (const u of users) {
    try {
      await sendEmail({ to: u.email!, subject: "Horaires : " + text.slice(0, 70), text: link ? `${text}\n\n${appUrl()}${link}` : text });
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
