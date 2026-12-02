import "server-only";
import { notFound, redirect } from "next/navigation";
import { db } from "./db";
import { isScheduler, loadRestaurantContext } from "./permissions";
import { requireUser } from "./session";

/** Pour les écrans de gestion : l'utilisateur doit gérer au moins une section. */
export async function requireSchedulerPage(restaurantId: string) {
  const user = await requireUser();
  const ctx = await loadRestaurantContext(user.id, restaurantId);
  if (!ctx) notFound();
  if (!isScheduler(ctx)) redirect("/app");
  const restaurant = await db.restaurant.findUniqueOrThrow({ where: { id: restaurantId } });
  return { user, ctx, restaurant };
}
