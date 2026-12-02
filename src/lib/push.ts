import webpush from "web-push";
import { db } from "./db";

export type PushPayload = { title: string; body: string; url?: string };

/** Envois capturés en test ou sans clés. */
const g = globalThis as unknown as { __pushOutbox?: { userId: string; payload: PushPayload }[] };
export const pushOutbox = (g.__pushOutbox ??= []);

export function pushPublicKey(): string | null {
  return process.env.VAPID_PUBLIC_KEY || null;
}

function configured(): boolean {
  const pub = process.env.VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv || process.env.NODE_ENV === "test") return false;
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || "mailto:horaires@exemple.com", pub, priv);
  return true;
}

export async function saveSubscription(userId: string, sub: { endpoint: string; keys: { p256dh: string; auth: string } }) {
  if (!sub.endpoint.startsWith("https://")) throw new Error("Abonnement invalide.");
  await db.pushSubscription.upsert({
    where: { endpoint: sub.endpoint },
    update: { userId, p256dh: sub.keys.p256dh, auth: sub.keys.auth },
    create: { userId, endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth },
  });
}

export async function removeSubscription(userId: string, endpoint: string) {
  await db.pushSubscription.deleteMany({ where: { userId, endpoint } });
}

export async function hasSubscription(userId: string) {
  return (await db.pushSubscription.count({ where: { userId } })) > 0;
}

/** Envoie à tous les appareils de chaque personne. Les abonnements expirés sont retirés. */
export async function sendPush(userIds: string[], payload: PushPayload): Promise<void> {
  if (userIds.length === 0) return;
  const subs = await db.pushSubscription.findMany({ where: { userId: { in: userIds } } });
  if (!configured()) {
    for (const s of subs) pushOutbox.push({ userId: s.userId, payload });
    return;
  }
  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 3600 });
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) await db.pushSubscription.delete({ where: { id: s.id } }).catch(() => {});
        else console.error("Notification non envoyée", status ?? e);
      }
    }),
  );
}
