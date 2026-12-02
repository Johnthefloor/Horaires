"use server";

import { redirect } from "next/navigation";
import { normalizeEmail } from "@/lib/email";
import { ValidationError, createOrganizationWithOwner, createRestaurant, signupOpen } from "@/lib/restaurants";
import { startSession } from "@/lib/session";
import { str, userMessage, withParam } from "@/lib/actions";

export async function signUp(form: FormData) {
  let restaurantId: string;
  try {
    if (!(await signupOpen())) throw new ValidationError("Les inscriptions sont fermées sur ce serveur. Demandez une invitation à votre gérant.");
    const email = normalizeEmail(str(form, "email"));
    if (!email) throw new Error("Courriel invalide.");
    const { user, org } = await createOrganizationWithOwner({
      orgName: str(form, "orgName"),
      ownerName: str(form, "ownerName"),
      email,
      password: str(form, "password"),
    });
    const restaurant = await createRestaurant(user.id, org.id, str(form, "restaurantName"));
    restaurantId = restaurant.id;
    await startSession(user.id);
  } catch (e) {
    redirect(withParam("/inscription", "erreur", userMessage(e) ?? (e instanceof Error ? e.message : "Erreur.")));
  }
  redirect(`/app/restaurants/${restaurantId}/postes?ok=${encodeURIComponent("Bienvenue! Vérifiez vos sections et postes, puis invitez votre équipe.")}`);
}
