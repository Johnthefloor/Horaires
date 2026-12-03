/** Au démarrage du serveur : copie de nuit des restaurants, vérifiée chaque heure. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NODE_ENV === "test") return;
  const email = process.env.BREVO_API_KEY ? "Brevo" : process.env.SMTP_HOST ? "SMTP" : process.env.RESEND_API_KEY ? "Resend" : "AUCUN (les courriels ne partent pas)";
  console.info(`[démarrage] courriel : ${email}, expéditeur : ${process.env.EMAIL_FROM || "(non défini)"}; textos : ${process.env.TWILIO_ACCOUNT_SID ? "Twilio" : "non branchés"}`);
  const { runNightlySnapshots } = await import("./lib/snapshots");
  const run = () => runNightlySnapshots().catch((e) => console.error("[copies] échec", e));
  setTimeout(run, 60_000);
  setInterval(run, 3_600_000);
}
