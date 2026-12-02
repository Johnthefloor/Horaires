/**
 * Crée le compte du propriétaire et son premier restaurant, sans passer par la page d'inscription.
 * Utilisation :
 *   npm run proprietaire:creer -- "Mathieu Lajoie" courriel@exemple.com "Groupe Lajoie" "Bâtiment B"
 * Le mot de passe est demandé dans le terminal (il n'apparaît pas à l'écran).
 */
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { db } from "../src/lib/db";
import { createOrganizationWithOwner, createRestaurant } from "../src/lib/restaurants";

async function main() {
  const [ownerName, email, orgName, restaurantName] = process.argv.slice(2);
  if (!ownerName || !email || !orgName || !restaurantName) {
    console.error('Utilisation : npm run proprietaire:creer -- "Nom" courriel "Entreprise" "Restaurant"');
    process.exit(1);
  }
  const rl = createInterface({ input: stdin, output: stdout });
  const password = await rl.question("Mot de passe (8 caractères ou plus) : ");
  rl.close();
  const { user, org } = await createOrganizationWithOwner({ ownerName, email: email.toLowerCase(), orgName, password });
  const restaurant = await createRestaurant(user.id, org.id, restaurantName);
  console.info(`Compte créé pour ${user.name}. Restaurant : ${restaurant.name}.`);
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
