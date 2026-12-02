/**
 * Données de démonstration pour le développement local seulement.
 * Propriétaire : demo@horaires.local / demo12345
 */
import { db } from "../src/lib/db";
import { createOrganizationWithOwner, createRestaurant } from "../src/lib/restaurants";

async function main() {
  if (process.env.NODE_ENV === "production") throw new Error("Pas de données de démonstration en production.");
  const existing = await db.user.findUnique({ where: { email: "demo@horaires.local" } });
  if (existing) {
    console.info("Les données de démonstration existent déjà.");
    return;
  }
  const { user, org } = await createOrganizationWithOwner({
    ownerName: "Propriétaire démo",
    email: "demo@horaires.local",
    orgName: "Groupe démo",
    password: "demo12345",
  });
  await createRestaurant(user.id, org.id, "Restaurant démo");
  console.info("Connexion : demo@horaires.local / demo12345");
}

main().finally(() => db.$disconnect());
