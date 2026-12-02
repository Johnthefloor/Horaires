"use server";

import { revalidatePath } from "next/cache";
import { runAndRedirect, str } from "@/lib/actions";
import { markAllRead } from "@/lib/notifications";
import { requireRestaurantContext } from "@/lib/permissions";
import {
  acceptSwap,
  cancelRequest,
  claimOpenShift,
  decideRequest,
  declareSick,
  offerReplacement,
  proposeSwap,
  requestTimeOff,
  takeReplacement,
} from "@/lib/requests";
import { deleteAvailabilityException, setAvailabilityException, setWeeklyAvailability } from "@/lib/schedule";
import { requireUser } from "@/lib/session";

async function ctxFrom(form: FormData) {
  const user = await requireUser();
  return requireRestaurantContext(user.id, str(form, "restaurantId"));
}

function back(form: FormData, fallback: string) {
  const b = str(form, "back");
  return b.startsWith("/app") ? b : fallback;
}

export async function offerReplacementAction(form: FormData) {
  await runAndRedirect(back(form, "/app/horaire"), "Votre quart est offert à vos collègues du même poste.", async () => {
    await offerReplacement(await ctxFrom(form), str(form, "shiftId"));
    revalidatePath("/app", "layout");
  });
}

export async function declareSickAction(form: FormData) {
  await runAndRedirect(back(form, "/app/horaire"), "Bon rétablissement. Votre gérant est averti.", async () => {
    await declareSick(await ctxFrom(form), str(form, "shiftId"), str(form, "reason"));
    revalidatePath("/app", "layout");
  });
}

export async function takeReplacementAction(form: FormData) {
  await runAndRedirect(back(form, "/app/demandes"), "Demande envoyée.", async () => {
    const r = await takeReplacement(await ctxFrom(form), str(form, "requestId"));
    revalidatePath("/app", "layout");
    return r.approved ? "Le quart est à vous." : "Demande envoyée au gérant.";
  });
}

export async function claimOpenShiftAction(form: FormData) {
  await runAndRedirect(back(form, "/app/demandes"), "Demande envoyée.", async () => {
    const r = await claimOpenShift(await ctxFrom(form), str(form, "shiftId"));
    revalidatePath("/app", "layout");
    return r.approved ? "Le quart est à vous." : "Demande envoyée au gérant.";
  });
}

export async function proposeSwapAction(form: FormData) {
  await runAndRedirect(back(form, "/app/demandes"), "Échange proposé à votre collègue.", async () => {
    await proposeSwap(await ctxFrom(form), str(form, "shiftId"), str(form, "targetShiftId"));
    revalidatePath("/app", "layout");
  });
}

export async function acceptSwapAction(form: FormData) {
  await runAndRedirect(back(form, "/app/demandes"), "Échange accepté.", async () => {
    const r = await acceptSwap(await ctxFrom(form), str(form, "requestId"));
    revalidatePath("/app", "layout");
    return r.approved ? "Échange fait." : "Échange accepté. En attente du gérant.";
  });
}

export async function requestTimeOffAction(form: FormData) {
  await runAndRedirect("/app/demandes", "Demande de congé envoyée.", async () => {
    await requestTimeOff(await ctxFrom(form), {
      startDate: str(form, "startDate"),
      endDate: str(form, "endDate") || str(form, "startDate"),
      reason: str(form, "reason"),
    });
    revalidatePath("/app", "layout");
  });
}

export async function cancelRequestAction(form: FormData) {
  await runAndRedirect(back(form, "/app/demandes"), "Demande annulée.", async () => {
    await cancelRequest(await ctxFrom(form), str(form, "requestId"));
    revalidatePath("/app", "layout");
  });
}

export async function decideRequestAction(form: FormData) {
  const approve = str(form, "decision") === "approve";
  await runAndRedirect(back(form, "/app"), approve ? "Demande acceptée." : "Demande refusée.", async () => {
    await decideRequest(await ctxFrom(form), str(form, "requestId"), approve);
    revalidatePath("/app", "layout");
  });
}

export async function saveWeeklyAvailabilityAction(form: FormData) {
  const user = await requireUser();
  await runAndRedirect("/app/disponibilites", "Disponibilités enregistrées.", async () => {
    await setWeeklyAvailability(
      user.id,
      Array.from({ length: 7 }, (_, weekday) => ({
        weekday,
        day: form.get(`day-${weekday}`) === "on",
        evening: form.get(`evening-${weekday}`) === "on",
      })),
    );
  });
}

export async function addAvailabilityExceptionAction(form: FormData) {
  const user = await requireUser();
  await runAndRedirect("/app/disponibilites", "Exception ajoutée.", async () => {
    await setAvailabilityException(user.id, {
      date: str(form, "date"),
      day: form.get("day") === "on",
      evening: form.get("evening") === "on",
      note: str(form, "note"),
    });
  });
}

export async function deleteAvailabilityExceptionAction(form: FormData) {
  const user = await requireUser();
  await runAndRedirect("/app/disponibilites", "Exception retirée.", async () => {
    await deleteAvailabilityException(user.id, str(form, "id"));
  });
}

export async function markNotificationsReadAction() {
  const user = await requireUser();
  await markAllRead(user.id);
  revalidatePath("/app", "layout");
}
