"use server";

import { redirect } from "next/navigation";
import { AuthError, requestLoginCode, verifyLoginCode, verifyPasswordLogin } from "@/lib/auth-core";
import { normalizeEmail } from "@/lib/email";
import { normalizePhone } from "@/lib/phone";
import { startSession } from "@/lib/session";
import { str, withParam } from "@/lib/actions";

function safeNext(v: string): string {
  return v.startsWith("/") && !v.startsWith("//") ? v : "/app";
}

export async function loginWithPassword(form: FormData) {
  const next = safeNext(str(form, "next"));
  const email = normalizeEmail(str(form, "email"));
  try {
    if (!email) throw new AuthError("Courriel ou mot de passe incorrect.");
    const user = await verifyPasswordLogin(email, str(form, "password"));
    await startSession(user.id);
  } catch (e) {
    const msg = e instanceof AuthError ? e.message : "Une erreur est survenue.";
    redirect(withParam("/connexion", "erreur", msg));
  }
  redirect(next === "/app" ? "/app/horaire" : next);
}

export async function sendCode(form: FormData) {
  const phone = normalizePhone(str(form, "phone"));
  if (!phone) redirect(withParam("/connexion?mode=texto", "erreur", "Numéro de cellulaire invalide."));
  await requestLoginCode(phone);
  redirect(`/connexion?mode=code&tel=${encodeURIComponent(phone)}`);
}

export async function loginWithCode(form: FormData) {
  const phone = normalizePhone(str(form, "phone")) ?? "";
  try {
    const user = await verifyLoginCode(phone, str(form, "code"));
    await startSession(user.id);
  } catch (e) {
    const msg = e instanceof AuthError ? e.message : "Une erreur est survenue.";
    redirect(withParam(`/connexion?mode=code&tel=${encodeURIComponent(phone)}`, "erreur", msg));
  }
  redirect("/app/horaire");
}
