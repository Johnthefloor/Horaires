import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // Gardé hors du paquet pour que le script d'installation puisse aussi l'utiliser (génération des clés).
  serverExternalPackages: ["web-push", "nodemailer"],
};

export default nextConfig;
