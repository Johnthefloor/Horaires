import type { OrgRole, RestaurantRole } from "@prisma/client";
import { db } from "./db";

/** Ce qu'un utilisateur peut faire dans un restaurant donné. */
export type RestaurantContext = {
  userId: string;
  orgId: string;
  restaurantId: string;
  orgRole: OrgRole;
  /** null si l'utilisateur n'a pas d'accès direct au restaurant (ex. propriétaire). */
  role: RestaurantRole | null;
  /** Accès de l'utilisateur à ce restaurant (null pour un propriétaire sans accès direct). */
  accessId: string | null;
  managedSectionIds: string[];
};

export class ForbiddenError extends Error {
  constructor(message = "Vous n'avez pas accès à cette action.") {
    super(message);
  }
}

export function isOwner(ctx: RestaurantContext): boolean {
  return ctx.orgRole === "OWNER";
}

/** Propriétaire ou gérant : tout le restaurant. */
export function canManageRestaurant(ctx: RestaurantContext): boolean {
  return isOwner(ctx) || ctx.role === "MANAGER";
}

/** Gérant, ou chef responsable de cette section. */
export function canManageSection(ctx: RestaurantContext, sectionId: string): boolean {
  return canManageRestaurant(ctx) || (ctx.role === "SECTION_LEAD" && ctx.managedSectionIds.includes(sectionId));
}

/** Gère au moins une section (accès aux écrans de gestion). */
export function isScheduler(ctx: RestaurantContext): boolean {
  return canManageRestaurant(ctx) || (ctx.role === "SECTION_LEAD" && ctx.managedSectionIds.length > 0);
}

/** Sections que l'utilisateur peut gérer, parmi celles du restaurant. */
export function manageableSectionIds(ctx: RestaurantContext, allSectionIds: string[]): string[] {
  if (canManageRestaurant(ctx)) return allSectionIds;
  if (ctx.role === "SECTION_LEAD") return allSectionIds.filter((id) => ctx.managedSectionIds.includes(id));
  return [];
}

/**
 * Qui peut inviter qui :
 * - propriétaire : n'importe quel rôle;
 * - gérant : chefs de section et employés;
 * - chef de section : employés, avec des postes de ses sections seulement.
 */
export function canInvite(
  ctx: RestaurantContext,
  role: RestaurantRole,
  targetSectionIds: string[],
): boolean {
  if (isOwner(ctx)) return true;
  if (ctx.role === "MANAGER") return role !== "MANAGER";
  if (ctx.role === "SECTION_LEAD") {
    return role === "EMPLOYEE" && targetSectionIds.every((id) => ctx.managedSectionIds.includes(id));
  }
  return false;
}

/** Charge le contexte d'un utilisateur pour un restaurant, ou null s'il n'y a pas accès. */
export async function loadRestaurantContext(userId: string, restaurantId: string): Promise<RestaurantContext | null> {
  const restaurant = await db.restaurant.findUnique({ where: { id: restaurantId }, select: { orgId: true } });
  if (!restaurant) return null;
  const membership = await db.membership.findUnique({
    where: { orgId_userId: { orgId: restaurant.orgId, userId } },
    include: {
      access: {
        where: { restaurantId, active: true },
        include: { managedSections: true },
      },
    },
  });
  if (!membership) return null;
  const access = membership.access[0] ?? null;
  if (membership.role !== "OWNER" && !access) return null;
  return {
    userId,
    orgId: restaurant.orgId,
    restaurantId,
    orgRole: membership.role,
    role: access?.role ?? null,
    accessId: access?.id ?? null,
    managedSectionIds: access?.managedSections.map((m) => m.sectionId) ?? [],
  };
}

export async function requireRestaurantContext(userId: string, restaurantId: string): Promise<RestaurantContext> {
  const ctx = await loadRestaurantContext(userId, restaurantId);
  if (!ctx) throw new ForbiddenError("Ce restaurant n'existe pas ou vous n'y avez pas accès.");
  return ctx;
}
