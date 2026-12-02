"use server";

import type { NotificationCategory } from "@prisma/client";
import { runAndRedirect } from "@/lib/actions";
import { CATEGORIES, setPrefs } from "@/lib/notifications";
import { removeSubscription, saveSubscription } from "@/lib/push";
import { requireUser } from "@/lib/session";

export async function savePrefsAction(form: FormData) {
  const user = await requireUser();
  await runAndRedirect("/app/compte", "Préférences enregistrées.", async () => {
    await setPrefs(
      user.id,
      CATEGORIES.map((category: NotificationCategory) => ({
        category,
        email: form.get(`email-${category}`) === "on",
        push: form.get(`push-${category}`) === "on",
      })),
    );
  });
}

type Sub = { endpoint: string; keys: { p256dh: string; auth: string } };

export async function subscribePushAction(sub: Sub): Promise<{ ok: boolean }> {
  const user = await requireUser();
  if (typeof sub?.endpoint !== "string" || typeof sub.keys?.p256dh !== "string" || typeof sub.keys?.auth !== "string") return { ok: false };
  await saveSubscription(user.id, sub);
  return { ok: true };
}

export async function unsubscribePushAction(endpoint: string): Promise<{ ok: boolean }> {
  const user = await requireUser();
  await removeSubscription(user.id, String(endpoint));
  return { ok: true };
}
