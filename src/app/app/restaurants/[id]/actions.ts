"use server";

import type { EmployeeVisibility, RestaurantRole } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { cancelInvitation, createInvitation, newInvitationLink, updateInvitation, type InvitationDelivery } from "@/lib/invitations";
import { DeliveryError, emailConfigured, sendEmail } from "@/lib/messaging";
import { INVITE_LINK_COOKIE } from "@/lib/invite-link";
import { requireRestaurantContext } from "@/lib/permissions";
import {
  createPosition,
  createSection,
  deleteSection,
  updatePosition,
  updateRestaurantSettings,
  updateSection,
  updateMemberContact,
  updateTeamMember,
} from "@/lib/restaurants";
import { requireUser } from "@/lib/session";
import { restoreSnapshot } from "@/lib/snapshots";
import { centsFromInput, runAndRedirect, str, strs } from "@/lib/actions";

async function ctxFor(form: FormData) {
  const user = await requireUser();
  const restaurantId = str(form, "restaurantId");
  return { ctx: await requireRestaurantContext(user.id, restaurantId), base: `/app/restaurants/${restaurantId}` };
}

const ROLES: RestaurantRole[] = ["MANAGER", "SECTION_LEAD", "EMPLOYEE"];

export async function inviteMember(form: FormData) {
  const { ctx, base } = await ctxFor(form);
  const role = str(form, "role") as RestaurantRole;
  await runAndRedirect(`${base}/equipe`, "Invitation envoyée.", async () => {
    if (!ROLES.includes(role)) throw new Error("Rôle invalide");
    const name = str(form, "name");
    const { url, delivery } = await createInvitation(ctx, {
      name: str(form, "name"),
      email: str(form, "email"),
      phone: str(form, "phone"),
      role,
      sectionIds: strs(form, "sectionIds"),
      positionIds: strs(form, "positionIds"),
      hourlyRateCents: centsFromInput(str(form, "hourlyRate")),
    });
    revalidatePath(`${base}/equipe`);
    return await afterInvite(base, name, url, delivery);
  });
}

/**
 * Garde le lien d'invitation quelques minutes pour que le gérant puisse le copier,
 * et dit clairement ce qui est parti. Si rien n'est parti, le message s'affiche en erreur.
 */
async function afterInvite(base: string, name: string, url: string, delivery: InvitationDelivery): Promise<string> {
  (await cookies()).set(INVITE_LINK_COOKIE, JSON.stringify({ name: name.trim(), url }), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: `${base}/equipe`,
    maxAge: 15 * 60,
  });
  if (!delivery.sent) {
    throw new DeliveryError(`Invitation créée, mais rien n'est parti. ${delivery.summary} Copiez le lien ci-dessous et envoyez-le vous-même (texto, Messenger).`);
  }
  return `Invitation envoyée. ${delivery.summary}`;
}

export async function saveMember(form: FormData) {
  const { ctx, base } = await ctxFor(form);
  await runAndRedirect(`${base}/equipe`, "Membre mis à jour.", async () => {
    await updateTeamMember(ctx, str(form, "accessId"), {
      positionIds: strs(form, "positionIds"),
      hourlyRateCents: centsFromInput(str(form, "hourlyRate")),
      active: str(form, "active") === "on",
    });
    revalidatePath(`${base}/equipe`);
  });
}

export async function saveMemberContact(form: FormData) {
  const { ctx, base } = await ctxFor(form);
  await runAndRedirect(`${base}/equipe`, "Coordonnées corrigées.", async () => {
    await updateMemberContact(ctx, str(form, "accessId"), { name: str(form, "name"), email: str(form, "email"), phone: str(form, "phone") });
    revalidatePath(`${base}/equipe`);
  });
}

export async function saveInvitation(form: FormData) {
  const { ctx, base } = await ctxFor(form);
  await runAndRedirect(`${base}/equipe`, "Invitation corrigée et renvoyée.", async () => {
    const name = str(form, "name");
    const { url, delivery } = await updateInvitation(ctx, str(form, "invitationId"), {
      name: str(form, "name"),
      email: str(form, "email"),
      phone: str(form, "phone"),
      positionIds: strs(form, "positionIds"),
      hourlyRateCents: centsFromInput(str(form, "hourlyRate")),
    });
    revalidatePath(`${base}/equipe`);
    return await afterInvite(base, name, url, delivery);
  });
}

/** Nouveau lien d'invitation à copier, sans rien envoyer. */
export async function inviteLink(form: FormData) {
  const { ctx, base } = await ctxFor(form);
  await runAndRedirect(`${base}/equipe`, "Nouveau lien prêt. L'ancien lien ne fonctionne plus.", async () => {
    const { name, url } = await newInvitationLink(ctx, str(form, "invitationId"));
    (await cookies()).set(INVITE_LINK_COOKIE, JSON.stringify({ name, url }), {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: `${base}/equipe`,
      maxAge: 15 * 60,
    });
    revalidatePath(`${base}/equipe`);
  });
}

/** Envoie un courriel d'essai à la personne connectée et montre la réponse exacte du service. */
export async function testEmail(form: FormData) {
  const user = await requireUser();
  const { base } = await ctxFor(form);
  await runAndRedirect(`${base}/equipe`, "", async () => {
    if (!user.email) throw new DeliveryError("Votre compte n'a pas de courriel. Ajoutez-en un dans Mon compte.");
    if (!emailConfigured()) throw new DeliveryError("Le courriel n'est pas branché sur le serveur (aucune clé Brevo).");
    try {
      await sendEmail({
        to: user.email,
        subject: "Brigade : courriel d'essai",
        text: "Ce courriel d'essai confirme que Brigade peut vous écrire. Si vous l'avez trouvé dans les indésirables, marquez-le « Pas un spam ».",
      });
    } catch (e) {
      if (e instanceof DeliveryError) throw e;
      console.error("[courriel] essai impossible :", e);
      throw new DeliveryError("Le service de courriel est injoignable depuis le serveur.");
    }
    return `Courriel d'essai accepté par le service d'envoi, pour ${user.email}. S'il n'arrive pas d'ici 5 minutes, regardez dans les indésirables.`;
  });
}

export async function removeInvitation(form: FormData) {
  const { ctx, base } = await ctxFor(form);
  await runAndRedirect(`${base}/equipe`, "Invitation annulée.", async () => {
    await cancelInvitation(ctx, str(form, "invitationId"));
    revalidatePath(`${base}/equipe`);
  });
}

export async function reactivateMember(form: FormData) {
  const { ctx, base } = await ctxFor(form);
  await runAndRedirect(`${base}/equipe`, "Membre réactivé.", async () => {
    await updateTeamMember(ctx, str(form, "accessId"), { active: true });
    revalidatePath(`${base}/equipe`);
  });
}

export async function addSection(form: FormData) {
  const { ctx, base } = await ctxFor(form);
  await runAndRedirect(`${base}/postes`, "Section ajoutée.", async () => {
    await createSection(ctx, { name: str(form, "name"), color: str(form, "color") || undefined });
    revalidatePath(`${base}/postes`);
  });
}

export async function saveSection(form: FormData) {
  const { ctx, base } = await ctxFor(form);
  await runAndRedirect(`${base}/postes`, "Section mise à jour.", async () => {
    await updateSection(ctx, str(form, "sectionId"), { name: str(form, "name"), color: str(form, "color") || undefined });
    revalidatePath(`${base}/postes`);
  });
}

export async function removeSection(form: FormData) {
  const { ctx, base } = await ctxFor(form);
  await runAndRedirect(`${base}/postes`, "Section supprimée.", async () => {
    await deleteSection(ctx, str(form, "sectionId"));
    revalidatePath(`${base}/postes`);
  });
}

export async function addPosition(form: FormData) {
  const { ctx, base } = await ctxFor(form);
  await runAndRedirect(`${base}/postes`, "Poste ajouté.", async () => {
    await createPosition(ctx, { sectionId: str(form, "sectionId"), name: str(form, "name"), color: str(form, "color") || undefined });
    revalidatePath(`${base}/postes`);
  });
}

export async function savePosition(form: FormData) {
  const { ctx, base } = await ctxFor(form);
  await runAndRedirect(`${base}/postes`, "Poste mis à jour.", async () => {
    await updatePosition(ctx, str(form, "positionId"), {
      name: str(form, "name"),
      color: str(form, "color") || undefined,
      sectionId: str(form, "sectionId") || undefined,
      archived: str(form, "archived") === "on",
    });
    revalidatePath(`${base}/postes`);
  });
}

export async function saveSettings(form: FormData) {
  const { ctx, base } = await ctxFor(form);
  await runAndRedirect(`${base}/reglages`, "Réglages enregistrés.", async () => {
    await updateRestaurantSettings(ctx, {
      name: str(form, "name"),
      timeStepMinutes: Number(str(form, "timeStepMinutes")),
      showEndTime: str(form, "showEndTime") === "on",
      employeeVisibility: str(form, "employeeVisibility") as EmployeeVisibility,
      replacementApproval: str(form, "replacementApproval") === "on",
      weekStartsOn: Number(str(form, "weekStartsOn")),
    });
    revalidatePath(base, "layout");
  });
}

export async function restoreCopy(form: FormData) {
  const { ctx, base } = await ctxFor(form);
  await runAndRedirect(`${base}/journal`, "C'est fait : le restaurant est revenu à cet état. Pour annuler, choisissez la copie « juste avant le retour ».", async () => {
    if (str(form, "confirm") !== "on") throw new Error("Cochez la case pour confirmer.");
    await restoreSnapshot(ctx, str(form, "snapshotId"));
    revalidatePath(base, "layout");
  });
}
