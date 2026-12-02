/**
 * Envoi de courriels (Resend) et de textos (Twilio).
 * Sans clés configurées, le message est écrit dans les journaux du serveur :
 * pratique en développement et pour l'essai.
 */

export type OutgoingEmail = { to: string; subject: string; text: string };
export type OutgoingSms = { to: string; body: string };

type Outbox = { emails: OutgoingEmail[]; sms: OutgoingSms[] };

// Boîte d'envoi en mémoire, utilisée par les tests.
const globalOutbox = globalThis as unknown as { __outbox?: Outbox };
export const outbox: Outbox = (globalOutbox.__outbox ??= { emails: [], sms: [] });

export async function sendEmail(msg: OutgoingEmail): Promise<void> {
  const key = process.env.RESEND_API_KEY;
  if (!key || process.env.NODE_ENV === "test") {
    outbox.emails.push(msg);
    if (process.env.NODE_ENV !== "test") console.info(`[courriel] à ${msg.to} : ${msg.subject}\n${msg.text}`);
    return;
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM ?? "Horaires <onboarding@resend.dev>",
      to: [msg.to],
      subject: msg.subject,
      text: msg.text,
    }),
  });
  if (!res.ok) throw new Error(`Échec d'envoi du courriel (${res.status})`);
}

export async function sendSms(msg: OutgoingSms): Promise<void> {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_FROM;
  if (!sid || !token || !from || process.env.NODE_ENV === "test") {
    outbox.sms.push(msg);
    if (process.env.NODE_ENV !== "test") console.info(`[texto] à ${msg.to} : ${msg.body}`);
    return;
  }
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ To: msg.to, From: from, Body: msg.body }),
  });
  if (!res.ok) throw new Error(`Échec d'envoi du texto (${res.status})`);
}
