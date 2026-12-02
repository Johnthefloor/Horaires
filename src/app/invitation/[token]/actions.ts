"use server";

import { redirect } from "next/navigation";
import { acceptInvitation } from "@/lib/invitations";
import { currentUser, startSession } from "@/lib/session";
import { str, userMessage, withParam } from "@/lib/actions";

export async function accept(form: FormData) {
  const token = str(form, "token");
  let restaurantId: string;
  try {
    const user = await currentUser();
    const useExisting = str(form, "mode") === "existant" && user;
    const result = await acceptInvitation(token, useExisting ? { existingUserId: user.id } : { password: str(form, "password") });
    if (!useExisting) await startSession(result.userId);
    restaurantId = result.restaurantId;
  } catch (e) {
    redirect(withParam(`/invitation/${token}`, "erreur", userMessage(e) ?? "Une erreur est survenue."));
  }
  redirect(`/app?ok=${encodeURIComponent("Bienvenue dans l'équipe!")}#r-${restaurantId}`);
}
