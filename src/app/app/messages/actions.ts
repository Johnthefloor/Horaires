"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { str, userMessage, withParam } from "@/lib/actions";
import { openDirect, sendMessage } from "@/lib/conversations";
import { requireRestaurantContext } from "@/lib/permissions";
import { requireUser } from "@/lib/session";

export async function openDirectAction(form: FormData) {
  const user = await requireUser();
  const [restaurantId, otherUserId] = str(form, "person").split(":");
  let target: string;
  try {
    const ctx = await requireRestaurantContext(user.id, restaurantId ?? "");
    const conv = await openDirect(ctx, otherUserId ?? "");
    target = `/app/messages/${conv.id}`;
  } catch (e) {
    const msg = userMessage(e);
    if (!msg) console.error(e);
    target = withParam("/app/messages", "erreur", msg ?? "Une erreur est survenue. Réessayez.");
  }
  redirect(target);
}

export async function sendMessageAction(_prev: { error?: string; sentAt?: number }, form: FormData): Promise<{ error?: string; sentAt?: number }> {
  const user = await requireUser();
  try {
    await sendMessage(user.id, str(form, "conversationId"), str(form, "body"));
  } catch (e) {
    const msg = userMessage(e);
    if (!msg) console.error(e);
    return { error: msg ?? "Le message n'a pas été envoyé. Réessayez." };
  }
  revalidatePath("/app", "layout");
  return { sentAt: Date.now() };
}
