"use server";

import { revalidatePath } from "next/cache";
import { userMessage } from "@/lib/actions";
import { requireRestaurantContext, type RestaurantContext } from "@/lib/permissions";
import {
  applyTemplate,
  assignShift,
  copyWeek,
  createShift,
  deleteShift,
  deleteTemplate,
  publishWeek,
  saveWeekAsTemplate,
  setDayNote,
  updateShift,
  type ShiftInput,
} from "@/lib/schedule";
import { requireUser } from "@/lib/session";

export type ActionResult = { ok: true; message?: string } | { ok: false; error: string };

async function run(restaurantId: string, fn: (ctx: RestaurantContext) => Promise<string | void>): Promise<ActionResult> {
  try {
    const user = await requireUser();
    const ctx = await requireRestaurantContext(user.id, restaurantId);
    const message = await fn(ctx);
    revalidatePath(`/app/restaurants/${restaurantId}/horaire`);
    return { ok: true, message: message || undefined };
  } catch (e) {
    const msg = userMessage(e);
    if (!msg) console.error(e);
    return { ok: false, error: msg ?? "Une erreur est survenue. Réessayez." };
  }
}

export async function createShiftAction(restaurantId: string, input: ShiftInput) {
  return run(restaurantId, async (ctx) => {
    await createShift(ctx, input);
  });
}

export async function updateShiftAction(restaurantId: string, shiftId: string, input: Partial<ShiftInput>) {
  return run(restaurantId, async (ctx) => {
    await updateShift(ctx, shiftId, input);
  });
}

export async function assignShiftAction(restaurantId: string, shiftId: string, accessId: string | null) {
  return run(restaurantId, async (ctx) => {
    await assignShift(ctx, shiftId, accessId);
  });
}

export async function deleteShiftAction(restaurantId: string, shiftId: string) {
  return run(restaurantId, async (ctx) => {
    await deleteShift(ctx, shiftId);
  });
}

export async function setDayNoteAction(restaurantId: string, date: string, text: string) {
  return run(restaurantId, async (ctx) => {
    await setDayNote(ctx, date, text);
  });
}

export async function copyWeekAction(restaurantId: string, from: string, to: string, withEmployees: boolean) {
  return run(restaurantId, async (ctx) => {
    const r = await copyWeek(ctx, from, to, withEmployees);
    return `${r.created} quarts copiés en brouillon.${r.skippedPeople ? ` ${r.skippedPeople} employé(s) non placé(s) à cause d'un conflit.` : ""}`;
  });
}

export async function applyTemplateAction(restaurantId: string, templateId: string, start: string, withEmployees: boolean) {
  return run(restaurantId, async (ctx) => {
    const r = await applyTemplate(ctx, templateId, start, withEmployees);
    return `Gabarit appliqué : ${r.created} quarts en brouillon.${r.skippedPeople ? ` ${r.skippedPeople} employé(s) non placé(s) à cause d'un conflit.` : ""}`;
  });
}

export async function saveTemplateAction(restaurantId: string, start: string, name: string) {
  return run(restaurantId, async (ctx) => {
    await saveWeekAsTemplate(ctx, start, name);
    return `Gabarit « ${name.trim()} » enregistré.`;
  });
}

export async function deleteTemplateAction(restaurantId: string, templateId: string) {
  return run(restaurantId, async (ctx) => {
    await deleteTemplate(ctx, templateId);
    return "Gabarit supprimé.";
  });
}

export async function publishWeekAction(restaurantId: string, start: string) {
  return run(restaurantId, async (ctx) => {
    const r = await publishWeek(ctx, start);
    return r.published === 0
      ? "Rien de nouveau à publier."
      : `${r.published} quarts publiés. ${r.notified} employé(s) averti(s).`;
  });
}
