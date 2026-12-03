import { endSession } from "@/lib/session";

// Redirection relative : derrière Caddy, request.url pointe vers l'adresse interne
// (localhost:3000), ce qui envoyait le navigateur sur une page introuvable.
export async function POST() {
  await endSession();
  return new Response(null, { status: 303, headers: { Location: "/connexion" } });
}

export async function GET() {
  await endSession();
  return new Response(null, { status: 303, headers: { Location: "/connexion" } });
}
