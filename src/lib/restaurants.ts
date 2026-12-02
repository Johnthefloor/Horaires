import type { EmployeeVisibility, RestaurantRole } from "@prisma/client";
import { db } from "./db";
import { hashPassword } from "./auth-core";
import { audit } from "./audit";
import { normalizeEmail } from "./email";
import { sendEmail, sendSms } from "./messaging";
import { formatPhone, normalizePhone } from "./phone";
import {
  ForbiddenError,
  canManageRestaurant,
  canManageSection,
  manageableSectionIds,
  type RestaurantContext,
} from "./permissions";

export class ValidationError extends Error {}

/** Sections et postes proposés à la création d'un restaurant. Le gérant peut tout changer. */
export const DEFAULT_SECTIONS: { name: string; color: string; positions: { name: string; color: string }[] }[] = [
  {
    name: "Salle",
    color: "#2F6FA8",
    positions: [
      { name: "Serveur", color: "#2F6FA8" },
      { name: "Hôtesse", color: "#B0417A" },
    ],
  },
  {
    name: "Bar",
    color: "#6B4BA8",
    positions: [
      { name: "Barman", color: "#6B4BA8" },
      { name: "Aide-bar", color: "#8A6CC0" },
    ],
  },
  {
    name: "Cuisine",
    color: "#B5561C",
    positions: [
      { name: "Chef", color: "#9A3412" },
      { name: "Sous-chef", color: "#B5561C" },
      { name: "Cuisinier", color: "#C2700F" },
      { name: "Commis", color: "#A68A0A" },
      { name: "Plongeur", color: "#5F6B76" },
    ],
  },
];

const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function cleanName(name: string, what: string): string {
  const n = name.trim().replace(/\s+/g, " ");
  if (!n) throw new ValidationError(`Le nom ${what} est obligatoire.`);
  if (n.length > 60) throw new ValidationError(`Le nom ${what} est trop long.`);
  return n;
}

function cleanColor(color: string | undefined, fallback: string): string {
  if (!color) return fallback;
  if (!COLOR_RE.test(color)) throw new ValidationError("Couleur invalide.");
  return color;
}

/** Inscription d'un nouveau client : crée l'organisation et son propriétaire. */
export async function createOrganizationWithOwner(input: {
  orgName: string;
  ownerName: string;
  email: string;
  password: string;
}) {
  const orgName = cleanName(input.orgName, "de l'entreprise");
  const ownerName = cleanName(input.ownerName, "du propriétaire");
  const existing = await db.user.findUnique({ where: { email: input.email } });
  if (existing) throw new ValidationError("Un compte existe déjà avec ce courriel. Connectez-vous.");
  const passwordHash = await hashPassword(input.password);
  return db.$transaction(async (tx) => {
    const user = await tx.user.create({ data: { name: ownerName, email: input.email, passwordHash } });
    const org = await tx.organization.create({ data: { name: orgName } });
    await tx.membership.create({ data: { orgId: org.id, userId: user.id, role: "OWNER" } });
    return { user, org };
  });
}

/** Restaurants visibles par l'utilisateur, avec son rôle dans chacun. */
export async function listRestaurantsForUser(userId: string) {
  const memberships = await db.membership.findMany({
    where: { userId },
    include: {
      org: { include: { restaurants: { orderBy: { name: "asc" } } } },
      access: { where: { active: true }, include: { restaurant: true } },
    },
  });
  const rows: { id: string; name: string; orgId: string; orgName: string; role: RestaurantRole | "OWNER" }[] = [];
  for (const m of memberships) {
    if (m.role === "OWNER") {
      for (const r of m.org.restaurants) rows.push({ id: r.id, name: r.name, orgId: m.orgId, orgName: m.org.name, role: "OWNER" });
    } else {
      for (const a of m.access) rows.push({ id: a.restaurant.id, name: a.restaurant.name, orgId: m.orgId, orgName: m.org.name, role: a.role });
    }
  }
  return { rows, ownedOrgIds: memberships.filter((m) => m.role === "OWNER").map((m) => m.orgId) };
}

/**
 * L'inscription publique crée une nouvelle entreprise. Sur un serveur privé, elle n'est ouverte que pour
 * le tout premier compte, sauf si INSCRIPTION_OUVERTE=oui (ex. pour accueillir d'autres restaurateurs).
 */
export async function signupOpen(): Promise<boolean> {
  if (process.env.INSCRIPTION_OUVERTE === "oui") return true;
  return (await db.organization.count()) === 0;
}

/** Seul le propriétaire crée un restaurant. Les sections et postes par défaut sont ajoutés. */
export async function createRestaurant(userId: string, orgId: string, name: string) {
  const membership = await db.membership.findUnique({ where: { orgId_userId: { orgId, userId } } });
  if (membership?.role !== "OWNER") throw new ForbiddenError("Seul le propriétaire peut ajouter un restaurant.");
  const clean = cleanName(name, "du restaurant");
  return db.$transaction(async (tx) => {
    const restaurant = await tx.restaurant.create({ data: { orgId, name: clean } });
    for (const [i, s] of DEFAULT_SECTIONS.entries()) {
      const section = await tx.section.create({
        data: { restaurantId: restaurant.id, name: s.name, color: s.color, sortOrder: i },
      });
      for (const [j, p] of s.positions.entries()) {
        await tx.position.create({
          data: { restaurantId: restaurant.id, sectionId: section.id, name: p.name, color: p.color, sortOrder: j },
        });
      }
    }
    return restaurant;
  });
}

export type RestaurantSettingsInput = {
  name?: string;
  timeStepMinutes?: number;
  showEndTime?: boolean;
  employeeVisibility?: EmployeeVisibility;
  replacementApproval?: boolean;
  weekStartsOn?: number;
};

export async function updateRestaurantSettings(ctx: RestaurantContext, input: RestaurantSettingsInput) {
  if (!canManageRestaurant(ctx)) throw new ForbiddenError("Seuls le propriétaire et les gérants changent les réglages.");
  if (input.timeStepMinutes !== undefined && ![5, 15, 60].includes(input.timeStepMinutes)) {
    throw new ValidationError("Le pas des heures doit être 5, 15 ou 60 minutes.");
  }
  if (input.weekStartsOn !== undefined && ![0, 1].includes(input.weekStartsOn)) {
    throw new ValidationError("La semaine commence le dimanche ou le lundi.");
  }
  const updated = await db.restaurant.update({
    where: { id: ctx.restaurantId },
    data: { ...input, name: input.name === undefined ? undefined : cleanName(input.name, "du restaurant") },
  });
  await audit(ctx, "settings.update", "a modifié les réglages du restaurant", input);
  return updated;
}

export async function getRestaurantStructure(ctx: RestaurantContext) {
  const restaurant = await db.restaurant.findUniqueOrThrow({
    where: { id: ctx.restaurantId },
    include: {
      sections: {
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        include: { positions: { orderBy: [{ archived: "asc" }, { sortOrder: "asc" }, { name: "asc" }] } },
      },
    },
  });
  const manageable = new Set(manageableSectionIds(ctx, restaurant.sections.map((s) => s.id)));
  return {
    ...restaurant,
    sections: restaurant.sections.map((s) => ({ ...s, canManage: manageable.has(s.id) })),
  };
}

// --- Sections (propriétaire et gérants) ---

export async function createSection(ctx: RestaurantContext, input: { name: string; color?: string }) {
  if (!canManageRestaurant(ctx)) throw new ForbiddenError("Seuls le propriétaire et les gérants créent des sections.");
  const name = cleanName(input.name, "de la section");
  const count = await db.section.count({ where: { restaurantId: ctx.restaurantId } });
  let section;
  try {
    section = await db.section.create({
      data: { restaurantId: ctx.restaurantId, name, color: cleanColor(input.color, "#5B6B7A"), sortOrder: count },
    });
  } catch {
    throw new ValidationError("Une section porte déjà ce nom.");
  }
  await audit(ctx, "section.create", `a créé la section « ${name} »`);
  return section;
}

export async function updateSection(ctx: RestaurantContext, sectionId: string, input: { name?: string; color?: string }) {
  if (!canManageRestaurant(ctx)) throw new ForbiddenError("Seuls le propriétaire et les gérants modifient les sections.");
  const before = await assertSectionInRestaurant(ctx, sectionId);
  let section;
  try {
    section = await db.section.update({
      where: { id: sectionId },
      data: {
        name: input.name === undefined ? undefined : cleanName(input.name, "de la section"),
        color: input.color === undefined ? undefined : cleanColor(input.color, "#5B6B7A"),
      },
    });
  } catch {
    throw new ValidationError("Une section porte déjà ce nom.");
  }
  const renamed = section.name !== before.name ? ` (renommée « ${section.name} »)` : "";
  await audit(ctx, "section.update", `a modifié la section « ${before.name} »${renamed}`);
  return section;
}

export async function deleteSection(ctx: RestaurantContext, sectionId: string) {
  if (!canManageRestaurant(ctx)) throw new ForbiddenError("Seuls le propriétaire et les gérants suppriment des sections.");
  const section = await assertSectionInRestaurant(ctx, sectionId);
  const positions = await db.position.count({ where: { sectionId } });
  if (positions > 0) throw new ValidationError("Déplacez ou supprimez d'abord les postes de cette section.");
  await db.section.delete({ where: { id: sectionId } });
  await audit(ctx, "section.delete", `a supprimé la section « ${section.name} »`, { name: section.name, color: section.color });
}

// --- Postes (gérants, ou chef pour ses sections) ---

export async function createPosition(ctx: RestaurantContext, input: { sectionId: string; name: string; color?: string }) {
  await assertSectionInRestaurant(ctx, input.sectionId);
  if (!canManageSection(ctx, input.sectionId)) throw new ForbiddenError("Vous ne gérez pas cette section.");
  const name = cleanName(input.name, "du poste");
  const count = await db.position.count({ where: { sectionId: input.sectionId } });
  let position;
  try {
    position = await db.position.create({
      data: {
        restaurantId: ctx.restaurantId,
        sectionId: input.sectionId,
        name,
        color: cleanColor(input.color, "#2F6FA8"),
        sortOrder: count,
      },
    });
  } catch {
    throw new ValidationError("Un poste porte déjà ce nom dans ce restaurant.");
  }
  await audit(ctx, "position.create", `a créé le poste « ${name} »`);
  return position;
}

export async function updatePosition(
  ctx: RestaurantContext,
  positionId: string,
  input: { name?: string; color?: string; sectionId?: string; archived?: boolean },
) {
  const position = await db.position.findFirst({ where: { id: positionId, restaurantId: ctx.restaurantId } });
  if (!position) throw new ValidationError("Poste introuvable.");
  if (!canManageSection(ctx, position.sectionId)) throw new ForbiddenError("Vous ne gérez pas cette section.");
  if (input.sectionId && input.sectionId !== position.sectionId) {
    await assertSectionInRestaurant(ctx, input.sectionId);
    if (!canManageSection(ctx, input.sectionId)) throw new ForbiddenError("Vous ne gérez pas la section de destination.");
  }
  let updated;
  try {
    updated = await db.position.update({
      where: { id: positionId },
      data: {
        name: input.name === undefined ? undefined : cleanName(input.name, "du poste"),
        color: input.color === undefined ? undefined : cleanColor(input.color, position.color),
        sectionId: input.sectionId,
        archived: input.archived,
      },
    });
  } catch {
    throw new ValidationError("Un poste porte déjà ce nom dans ce restaurant.");
  }
  const verb =
    updated.archived && !position.archived ? "a archivé" : !updated.archived && position.archived ? "a réactivé" : "a modifié";
  const renamed = updated.name !== position.name ? ` (renommé « ${updated.name} »)` : "";
  await audit(ctx, "position.update", `${verb} le poste « ${position.name} »${renamed}`);
  return updated;
}

async function assertSectionInRestaurant(ctx: RestaurantContext, sectionId: string) {
  const s = await db.section.findFirst({ where: { id: sectionId, restaurantId: ctx.restaurantId } });
  if (!s) throw new ValidationError("Section introuvable.");
  return s;
}

// --- Équipe ---

/**
 * Membres du restaurant. Le taux horaire n'est retourné qu'à ceux qui gèrent
 * une section où l'employé a un poste (ou tout le restaurant).
 */
export async function listTeam(ctx: RestaurantContext) {
  const access = await db.restaurantAccess.findMany({
    where: { restaurantId: ctx.restaurantId },
    include: {
      membership: { include: { user: true } },
      positions: { include: { position: true } },
      managedSections: { include: { section: true } },
    },
    orderBy: { membership: { user: { name: "asc" } } },
  });
  const full = canManageRestaurant(ctx);
  return access.map((a) => {
    const sectionIds = a.positions.map((p) => p.position.sectionId);
    const canEdit = full || (a.role === "EMPLOYEE" && sectionIds.length > 0 && sectionIds.every((id) => canManageSection(ctx, id)));
    return {
      accessId: a.id,
      userId: a.membership.userId,
      name: a.membership.user.name,
      email: a.membership.user.email,
      phone: a.membership.user.phone,
      role: a.role,
      active: a.active,
      positions: a.positions.map((p) => ({ id: p.position.id, name: p.position.name, color: p.position.color })),
      managedSections: a.managedSections.map((m) => ({ id: m.section.id, name: m.section.name })),
      hourlyRateCents: canEdit ? a.hourlyRateCents : undefined,
      canEdit,
    };
  });
}

export async function updateTeamMember(
  ctx: RestaurantContext,
  accessId: string,
  input: { positionIds?: string[]; hourlyRateCents?: number | null; active?: boolean },
) {
  const team = await listTeam(ctx);
  const member = team.find((m) => m.accessId === accessId);
  if (!member) throw new ValidationError("Membre introuvable.");
  if (!member.canEdit) throw new ForbiddenError("Vous ne pouvez pas modifier ce membre.");
  if (input.hourlyRateCents != null && (input.hourlyRateCents < 0 || input.hourlyRateCents > 50_000)) {
    throw new ValidationError("Taux horaire invalide.");
  }
  const before = await db.restaurantAccess.findUniqueOrThrow({ where: { id: accessId } });
  await db.$transaction(async (tx) => {
    if (input.positionIds) {
      const positions = await tx.position.findMany({
        where: { id: { in: input.positionIds }, restaurantId: ctx.restaurantId },
      });
      if (positions.length !== input.positionIds.length) throw new ValidationError("Poste invalide.");
      if (positions.some((p) => !canManageSection(ctx, p.sectionId))) {
        throw new ForbiddenError("Vous ne gérez pas la section d'un de ces postes.");
      }
      await tx.employeePosition.deleteMany({ where: { accessId } });
      await tx.employeePosition.createMany({ data: positions.map((p) => ({ accessId, positionId: p.id })) });
    }
    await tx.restaurantAccess.update({
      where: { id: accessId },
      data: { hourlyRateCents: input.hourlyRateCents, active: input.active },
    });
  });
  const changes: string[] = [];
  if (input.active === false && before.active) changes.push(`a retiré ${member.name} de l'équipe`);
  if (input.active === true && !before.active) changes.push(`a réactivé ${member.name}`);
  if (input.hourlyRateCents !== undefined && input.hourlyRateCents !== before.hourlyRateCents) changes.push(`a changé le taux horaire de ${member.name}`);
  const oldPositions = [...member.positions.map((p) => p.id)].sort().join(",");
  if (input.positionIds && [...input.positionIds].sort().join(",") !== oldPositions) changes.push(`a changé les postes de ${member.name}`);
  if (changes.length) {
    await audit(ctx, input.active === false && before.active ? "team.deactivate" : "team.update", changes.join(", "), {
      accessId,
      before: { active: before.active, hourlyRateCents: before.hourlyRateCents, positions: member.positions.map((p) => p.name) },
      after: { active: input.active ?? before.active, hourlyRateCents: input.hourlyRateCents === undefined ? before.hourlyRateCents : input.hourlyRateCents, positionIds: input.positionIds ?? null },
    });
  }
}

/**
 * Corrige le nom, le courriel ou le cellulaire d'un membre (ex. une faute à l'invitation).
 * Le propriétaire peut corriger tout le monde; un gérant ou un responsable, les employés qu'il gère.
 * Refusé si la personne a aussi un compte chez une autre entreprise : c'est alors à elle de changer ses coordonnées.
 * L'ancienne adresse est avertie du changement, pour qu'on ne puisse pas détourner un compte en silence.
 */
export async function updateMemberContact(
  ctx: RestaurantContext,
  accessId: string,
  input: { name: string; email?: string; phone?: string },
) {
  const member = (await listTeam(ctx)).find((m) => m.accessId === accessId);
  if (!member) throw new ValidationError("Membre introuvable.");
  if (!member.canEdit || (!canManageRestaurant(ctx) && member.role !== "EMPLOYEE") || (member.role === "MANAGER" && ctx.orgRole !== "OWNER")) {
    throw new ForbiddenError("Vous ne pouvez pas modifier les coordonnées de ce membre.");
  }
  const user = await db.user.findUniqueOrThrow({ where: { id: member.userId }, include: { memberships: true } });
  if (user.memberships.some((m) => m.orgId !== ctx.orgId)) {
    throw new ValidationError("Cette personne utilise aussi l'app ailleurs : elle doit changer ses coordonnées elle-même.");
  }
  const name = cleanName(input.name, "de la personne");
  const email = input.email?.trim() ? normalizeEmail(input.email) : null;
  const phone = input.phone?.trim() ? normalizePhone(input.phone) : null;
  if (input.email?.trim() && !email) throw new ValidationError("Courriel invalide.");
  if (input.phone?.trim() && !phone) throw new ValidationError("Numéro de cellulaire invalide.");
  if (!email && !phone) throw new ValidationError("Gardez au moins un courriel ou un cellulaire.");
  const taken = await db.user.findFirst({
    where: { id: { not: user.id }, OR: [...(email ? [{ email }] : []), ...(phone ? [{ phone }] : [])] },
  });
  if (taken) throw new ValidationError("Ce courriel ou ce cellulaire est déjà utilisé par un autre compte.");

  await db.user.update({ where: { id: user.id }, data: { name, email, phone } });

  const changes: string[] = [];
  if (name !== user.name) changes.push(`le nom (${user.name} devient ${name})`);
  if (email !== user.email) changes.push(`le courriel (${user.email ?? "aucun"} devient ${email ?? "aucun"})`);
  if (phone !== user.phone) changes.push(`le cellulaire (${user.phone ? formatPhone(user.phone) : "aucun"} devient ${phone ? formatPhone(phone) : "aucun"})`);
  if (!changes.length) return;
  const notice = `Les coordonnées de votre compte d'horaires ont été modifiées par votre gestionnaire. Si ce n'est pas normal, parlez-en au propriétaire du restaurant.`;
  if (user.email && user.email !== email) await sendEmail({ to: user.email, subject: "Votre courriel a été changé", text: notice }).catch(() => {});
  if (user.phone && user.phone !== phone) await sendSms({ to: user.phone, body: notice }).catch(() => {});
  await audit(ctx, "team.contact", `a corrigé ${changes.join(", ")} de ${name}`, { accessId, before: { name: user.name, email: user.email, phone: user.phone }, after: { name, email, phone } });
}
