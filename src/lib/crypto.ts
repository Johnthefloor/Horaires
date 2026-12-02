import { createHash, randomBytes, randomInt } from "node:crypto";

/** Jeton aléatoire pour les sessions et les invitations (envoyé à l'utilisateur). */
export function newToken(): string {
  return randomBytes(32).toString("base64url");
}

/** On ne stocke que l'empreinte d'un jeton, jamais le jeton lui-même. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Code à 6 chiffres pour la connexion par texto. */
export function newSixDigitCode(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, "0");
}
