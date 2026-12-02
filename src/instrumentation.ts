/** Au démarrage du serveur : copie de nuit des restaurants, vérifiée chaque heure. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NODE_ENV === "test") return;
  const { runNightlySnapshots } = await import("./lib/snapshots");
  const run = () => runNightlySnapshots().catch((e) => console.error("[copies] échec", e));
  setTimeout(run, 60_000);
  setInterval(run, 3_600_000);
}
