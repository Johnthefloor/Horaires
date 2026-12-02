import { db } from "@/lib/db";
import { acceptInvitation, createInvitation } from "@/lib/invitations";
import { requireRestaurantContext } from "@/lib/permissions";
import { createOrganizationWithOwner, createRestaurant } from "@/lib/restaurants";

export async function setupOwner() {
  const { user, org } = await createOrganizationWithOwner({
    orgName: "Groupe Test",
    ownerName: "Mathieu",
    email: "proprio@test.ca",
    password: "motdepasse1",
  });
  const restaurant = await createRestaurant(user.id, org.id, "Bâtiment B");
  const ctx = await requireRestaurantContext(user.id, restaurant.id);
  return { owner: user, org, restaurant, ownerCtx: ctx };
}

export async function sectionByName(restaurantId: string, name: string) {
  return db.section.findFirstOrThrow({ where: { restaurantId, name }, include: { positions: true } });
}

export function tokenFromUrl(url: string): string {
  return url.split("/invitation/")[1];
}

/** Invite puis accepte; retourne le contexte du nouveau membre. */
export async function inviteAndAccept(
  ctx: Awaited<ReturnType<typeof requireRestaurantContext>>,
  input: Parameters<typeof createInvitation>[1],
) {
  const { url } = await createInvitation(ctx, input);
  const { userId } = await acceptInvitation(tokenFromUrl(url), { password: "motdepasse1" });
  return requireRestaurantContext(userId, ctx.restaurantId);
}
