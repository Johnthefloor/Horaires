import type { RestaurantRole } from "@prisma/client";
import { db } from "./db";
import { hashPassword } from "./auth-core";
import { hashToken, newToken } from "./crypto";
import { normalizeEmail } from "./email";
import { sendEmail, sendSms } from "./messaging";
import { normalizePhone } from "./phone";
import { ForbiddenError, canInvite, type RestaurantContext } from "./permissions";
import { ValidationError } from "./restaurants";
import { audit } from "./audit";

const INVITE_DAYS = 14;

export type InvitationInput = {
  name: string;
  email?: string;
  phone?: string;
  role: RestaurantRole;
  sectionIds?: string[]; // pour un chef de section
  positionIds?: string[];
  hourlyRateCents?: number | null;
};

export function appUrl(): string {
  return (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
}

/** Crée l'invitation et l'envoie par courriel et/ou texto. Retourne le lien. */
export async function createInvitation(ctx: RestaurantContext, input: InvitationInput) {
  const name = input.name.trim();
  if (!name) throw new ValidationError("Le nom est obligatoire.");
  const email = input.email?.trim() ? normalizeEmail(input.email) : null;
  const phone = input.phone?.trim() ? normalizePhone(input.phone) : null;
  if (input.email?.trim() && !email) throw new ValidationError("Courriel invalide.");
  if (input.phone?.trim() && !phone) throw new ValidationError("Numéro de cellulaire invalide.");
  if (!email && !phone) throw new ValidationError("Entrez un courriel ou un numéro de cellulaire.");

  const sectionIds = input.role === "SECTION_LEAD" ? [...new Set(input.sectionIds ?? [])] : [];
  if (input.role === "SECTION_LEAD" && sectionIds.length === 0) {
    throw new ValidationError("Choisissez au moins une section pour ce responsable.");
  }
  const positionIds = [...new Set(input.positionIds ?? [])];

  const [sections, positions] = await Promise.all([
    db.section.findMany({ where: { id: { in: sectionIds }, restaurantId: ctx.restaurantId } }),
    db.position.findMany({ where: { id: { in: positionIds }, restaurantId: ctx.restaurantId, archived: false } }),
  ]);
  if (sections.length !== sectionIds.length) throw new ValidationError("Section invalide.");
  if (positions.length !== positionIds.length) throw new ValidationError("Poste invalide.");

  const touchedSections = [...new Set([...sectionIds, ...positions.map((p) => p.sectionId)])];
  if (!canInvite(ctx, input.role, touchedSections)) {
    throw new ForbiddenError("Vous ne pouvez pas inviter ce rôle ou dans ces sections.");
  }

  const token = newToken();
  const restaurant = await db.restaurant.findUniqueOrThrow({ where: { id: ctx.restaurantId } });
  const inviter = await db.user.findUniqueOrThrow({ where: { id: ctx.userId } });
  const invitation = await db.invitation.create({
    data: {
      tokenHash: hashToken(token),
      orgId: ctx.orgId,
      restaurantId: ctx.restaurantId,
      name,
      email,
      phone,
      role: input.role,
      sectionIds,
      positionIds,
      hourlyRateCents: input.hourlyRateCents ?? null,
      invitedById: ctx.userId,
      expiresAt: new Date(Date.now() + INVITE_DAYS * 86_400_000),
    },
  });

  const url = `${appUrl()}/invitation/${token}`;
  const text = `${inviter.name} vous invite à rejoindre l'horaire de ${restaurant.name}. Ouvrez ce lien pour créer votre accès : ${url}`;
  if (email) await sendEmail({ to: email, subject: `Invitation : horaire de ${restaurant.name}`, text });
  if (phone) await sendSms({ to: phone, body: text });
  const roleWord = { MANAGER: "gérant", SECTION_LEAD: "responsable de section", EMPLOYEE: "employé" }[input.role];
  await audit(ctx, "team.invite", `a invité ${name} comme ${roleWord}`, { email, phone, role: input.role, positions: positions.map((p) => p.name) });
  return { invitation, url };
}

export async function findPendingInvitation(token: string) {
  const invitation = await db.invitation.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { restaurant: true, org: true },
  });
  if (!invitation || invitation.acceptedAt || invitation.expiresAt < new Date()) return null;
  return invitation;
}

/**
 * Accepte une invitation. Si un compte existe déjà avec le même courriel ou
 * cellulaire (ex. employé de deux restaurants), on lui ajoute l'accès.
 * Sinon, on crée le compte avec le mot de passe donné.
 */
export async function acceptInvitation(token: string, input: { password?: string; existingUserId?: string }) {
  const invitation = await findPendingInvitation(token);
  if (!invitation) throw new ValidationError("Cette invitation n'est plus valide. Demandez-en une nouvelle.");

  let userId = input.existingUserId ?? null;
  if (!userId) {
    const existing = await db.user.findFirst({
      where: {
        OR: [
          ...(invitation.email ? [{ email: invitation.email }] : []),
          ...(invitation.phone ? [{ phone: invitation.phone }] : []),
        ],
      },
    });
    if (existing) {
      throw new ValidationError("Un compte existe déjà avec ce courriel ou ce numéro. Connectez-vous pour accepter l'invitation.");
    }
    if (!input.password) throw new ValidationError("Choisissez un mot de passe.");
  }
  const passwordHash = userId ? null : await hashPassword(input.password!);

  return db.$transaction(async (tx) => {
    if (!userId) {
      const user = await tx.user.create({
        data: { name: invitation.name, email: invitation.email, phone: invitation.phone, passwordHash },
      });
      userId = user.id;
    }
    const membership = await tx.membership.upsert({
      where: { orgId_userId: { orgId: invitation.orgId, userId } },
      update: {},
      create: { orgId: invitation.orgId, userId, role: "MEMBER" },
    });
    const access = await tx.restaurantAccess.upsert({
      where: { membershipId_restaurantId: { membershipId: membership.id, restaurantId: invitation.restaurantId } },
      update: { role: invitation.role, active: true, hourlyRateCents: invitation.hourlyRateCents ?? undefined },
      create: {
        membershipId: membership.id,
        restaurantId: invitation.restaurantId,
        role: invitation.role,
        hourlyRateCents: invitation.hourlyRateCents,
      },
    });
    if (invitation.sectionIds.length) {
      await tx.managedSection.createMany({
        data: invitation.sectionIds.map((sectionId) => ({ accessId: access.id, sectionId })),
        skipDuplicates: true,
      });
    }
    if (invitation.positionIds.length) {
      await tx.employeePosition.createMany({
        data: invitation.positionIds.map((positionId) => ({ accessId: access.id, positionId })),
        skipDuplicates: true,
      });
    }
    await tx.invitation.update({ where: { id: invitation.id }, data: { acceptedAt: new Date() } });
    return { userId: userId!, restaurantId: invitation.restaurantId };
  });
}

export async function listPendingInvitations(ctx: RestaurantContext) {
  return db.invitation.findMany({
    where: { restaurantId: ctx.restaurantId, acceptedAt: null }, // les expirées aussi, pour pouvoir les renvoyer
    orderBy: { createdAt: "desc" },
  });
}

async function pendingInvitationFor(ctx: RestaurantContext, invitationId: string) {
  const inv = await db.invitation.findFirst({ where: { id: invitationId, restaurantId: ctx.restaurantId, acceptedAt: null } });
  if (!inv) throw new ValidationError("Cette invitation a déjà été acceptée ou n'existe plus.");
  const positions = await db.position.findMany({ where: { id: { in: inv.positionIds } }, select: { sectionId: true } });
  if (!canInvite(ctx, inv.role, [...new Set([...inv.sectionIds, ...positions.map((p) => p.sectionId)])])) {
    throw new ForbiddenError("Vous ne pouvez pas modifier cette invitation.");
  }
  return inv;
}

/**
 * Corrige une invitation pas encore acceptée (nom, courriel, cellulaire, postes, taux) et la renvoie.
 * L'ancien lien cesse de fonctionner : un nouveau part à la bonne adresse.
 */
export async function updateInvitation(
  ctx: RestaurantContext,
  invitationId: string,
  input: { name: string; email?: string; phone?: string; positionIds?: string[]; hourlyRateCents?: number | null },
) {
  const old = await pendingInvitationFor(ctx, invitationId);
  const { invitation, url } = await createInvitation(ctx, {
    name: input.name,
    email: input.email,
    phone: input.phone,
    role: old.role,
    sectionIds: old.sectionIds,
    positionIds: input.positionIds ?? old.positionIds,
    hourlyRateCents: input.hourlyRateCents === undefined ? old.hourlyRateCents : input.hourlyRateCents,
  });
  await db.invitation.delete({ where: { id: old.id } });
  return { invitation, url };
}

/** Annule une invitation en attente : son lien ne fonctionne plus. */
export async function cancelInvitation(ctx: RestaurantContext, invitationId: string) {
  const inv = await pendingInvitationFor(ctx, invitationId);
  await db.invitation.delete({ where: { id: inv.id } });
  await audit(ctx, "team.invite.cancel", `a annulé l'invitation de ${inv.name}`, { email: inv.email, phone: inv.phone });
}
