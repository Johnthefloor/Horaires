import nodemailer from "nodemailer";

/**
 * Envoi de courriels (Brevo, Resend ou SMTP) et de textos (Twilio).
 * Sans clés configurées, le message est écrit dans les journaux du serveur :
 * pratique en développement et pour l'essai.
 */

export type OutgoingEmail = { to: string; subject: string; text: string };
export type OutgoingSms = { to: string; body: string };

type Outbox = { emails: OutgoingEmail[]; sms: OutgoingSms[] };

// Boîte d'envoi en mémoire, utilisée par les tests.
const globalOutbox = globalThis as unknown as { __outbox?: Outbox };
export const outbox: Outbox = (globalOutbox.__outbox ??= { emails: [], sms: [] });

let smtp: ReturnType<typeof nodemailer.createTransport> | null = null;

function smtpTransport() {
  if (!smtp) {
    const port = Number(process.env.SMTP_PORT || 465);
    smtp = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD },
    });
  }
  return smtp;
}

/** « Nom <adresse> » -> { name, email } */
export function parseSender(from: string): { name?: string; email: string } {
  const m = from.match(/^\s*(.*?)\s*<([^>]+)>\s*$/);
  return m ? { name: m[1] || undefined, email: m[2].trim() } : { email: from.trim() };
}

export async function sendEmail(msg: OutgoingEmail): Promise<void> {
  const brevo = process.env.BREVO_API_KEY;
  if (brevo && process.env.NODE_ENV !== "test") {
    const res = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": brevo, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        sender: parseSender(process.env.EMAIL_FROM || ""),
        to: [{ email: msg.to }],
        subject: msg.subject,
        textContent: msg.text,
      }),
    });
    if (!res.ok) throw new Error(`Échec d'envoi du courriel (${res.status})`);
    return;
  }
  if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.NODE_ENV !== "test") {
    const user = process.env.SMTP_USER;
    await smtpTransport().sendMail({
      from: process.env.EMAIL_FROM || `Horaires <${user}>`,
      to: msg.to,
      subject: msg.subject,
      text: msg.text,
    });
    return;
  }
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
