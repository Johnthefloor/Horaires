import "server-only";
import { redirect } from "next/navigation";
import { AuthError } from "./auth-core";
import { ForbiddenError } from "./permissions";
import { ValidationError } from "./restaurants";
import { DeliveryError } from "./messaging";

/** Message d'erreur montrable à l'utilisateur, ou null pour une erreur imprévue. */
export function userMessage(e: unknown): string | null {
  if (e instanceof ValidationError || e instanceof ForbiddenError || e instanceof AuthError || e instanceof DeliveryError) return e.message;
  return null;
}

/**
 * Exécute une action de formulaire puis revient sur `path` avec un message.
 * Les erreurs prévues s'affichent; les autres sont journalisées.
 */
export async function runAndRedirect(path: string, okMessage: string, fn: () => Promise<unknown>): Promise<never> {
  let target: string;
  try {
    const result = await fn();
    target = withParam(path, "ok", typeof result === "string" ? result : okMessage);
  } catch (e) {
    const msg = userMessage(e);
    if (!msg) console.error(e);
    target = withParam(path, "erreur", msg ?? "Une erreur est survenue. Réessayez.");
  }
  redirect(target);
}

export function withParam(path: string, key: string, value: string): string {
  const [base, query = ""] = path.split("?");
  const params = new URLSearchParams(query);
  params.set(key, value);
  return `${base}?${params.toString()}`;
}

export function str(form: FormData, key: string): string {
  const v = form.get(key);
  return typeof v === "string" ? v : "";
}

export function strs(form: FormData, key: string): string[] {
  return form.getAll(key).filter((v): v is string => typeof v === "string" && v !== "");
}

/** "17,50" ou "17.50" → 1750 cents; vide → null. */
export function centsFromInput(value: string): number | null {
  const v = value.trim().replace(",", ".");
  if (!v) return null;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new ValidationError("Taux horaire invalide.");
  return Math.round(n * 100);
}
