import type { Prisma } from "@prisma/client";
import { db } from "./db";
import { ForbiddenError, isOwner, type RestaurantContext } from "./permissions";

/**
 * Note une action de gestion dans le journal du propriétaire.
 * Ne bloque jamais l'action elle-même : une erreur d'écriture est seulement affichée dans les journaux du serveur.
 */
export async function audit(ctx: RestaurantContext, action: string, summary: string, details?: Prisma.InputJsonValue) {
  try {
    const user = await db.user.findUnique({ where: { id: ctx.userId }, select: { name: true } });
    await db.auditLog.create({
      data: {
        orgId: ctx.orgId,
        restaurantId: ctx.restaurantId,
        actorUserId: ctx.userId,
        actorName: user?.name ?? "Inconnu",
        action,
        summary,
        details,
      },
    });
  } catch (e) {
    console.error("[journal] écriture impossible", e);
  }
}

/** Entrées du journal d'un restaurant, les plus récentes d'abord. Propriétaire seulement. */
export async function listAudit(ctx: RestaurantContext, opts: { actorUserId?: string; take?: number } = {}) {
  if (!isOwner(ctx)) throw new ForbiddenError("Seul le propriétaire consulte le journal.");
  return db.auditLog.findMany({
    where: { restaurantId: ctx.restaurantId, actorUserId: opts.actorUserId || undefined },
    orderBy: { createdAt: "desc" },
    take: opts.take ?? 300,
  });
}
