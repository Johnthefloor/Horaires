import bcrypt from "bcryptjs";
import { db } from "./db";
import { hashToken, newSixDigitCode, newToken } from "./crypto";
import { sendSms } from "./messaging";

export const SESSION_DAYS = 60;
const CODE_MINUTES = 10;
const CODE_MAX_ATTEMPTS = 5;

export class AuthError extends Error {}

export async function hashPassword(password: string): Promise<string> {
  if (password.length < 8) throw new AuthError("Le mot de passe doit avoir au moins 8 caractères.");
  return bcrypt.hash(password, 10);
}

/** Crée une session et retourne le jeton à mettre dans le témoin (cookie). */
export async function createSession(userId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = newToken();
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await db.session.create({ data: { userId, tokenHash: hashToken(token), expiresAt } });
  return { token, expiresAt };
}

export async function userFromSessionToken(token: string | undefined | null) {
  if (!token) return null;
  const session = await db.session.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: true },
  });
  if (!session || session.expiresAt < new Date()) return null;
  return session.user;
}

export async function deleteSession(token: string): Promise<void> {
  await db.session.deleteMany({ where: { tokenHash: hashToken(token) } });
}

export async function verifyPasswordLogin(email: string, password: string) {
  const user = await db.user.findUnique({ where: { email } });
  // Comparaison faite même si l'utilisateur n'existe pas, pour ne rien révéler par le délai.
  const ok = await bcrypt.compare(password, user?.passwordHash ?? "$2a$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinv");
  if (!user || !user.passwordHash || !ok) throw new AuthError("Courriel ou mot de passe incorrect.");
  return user;
}

/** Envoie un code de connexion par texto, si le numéro appartient à un utilisateur. */
export async function requestLoginCode(phone: string): Promise<void> {
  const user = await db.user.findUnique({ where: { phone } });
  if (!user) return; // on ne révèle pas si le numéro existe
  const code = newSixDigitCode();
  await db.loginCode.create({
    data: { phone, codeHash: hashToken(code), expiresAt: new Date(Date.now() + CODE_MINUTES * 60_000) },
  });
  await sendSms({ to: phone, body: `Votre code de connexion Horaires : ${code}. Il expire dans ${CODE_MINUTES} minutes.` });
}

export async function verifyLoginCode(phone: string, code: string) {
  const entry = await db.loginCode.findFirst({
    where: { phone, usedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: "desc" },
  });
  if (!entry || entry.attempts >= CODE_MAX_ATTEMPTS) throw new AuthError("Code expiré. Demandez un nouveau code.");
  if (entry.codeHash !== hashToken(code.trim())) {
    await db.loginCode.update({ where: { id: entry.id }, data: { attempts: { increment: 1 } } });
    throw new AuthError("Code incorrect.");
  }
  await db.loginCode.update({ where: { id: entry.id }, data: { usedAt: new Date() } });
  const user = await db.user.findUnique({ where: { phone } });
  if (!user) throw new AuthError("Code incorrect.");
  return user;
}
