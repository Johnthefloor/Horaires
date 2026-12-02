import type { Metadata } from "next";
import { Brand } from "@/components/Brand";
import { PrintButton } from "@/components/PrintButton";
import { requireUser } from "@/lib/session";
import { installQrSvg, installUrl } from "@/lib/qr";

export const metadata: Metadata = { title: "Affiche : installer Brigade" };

export default async function AffichePage() {
  await requireUser();
  const svg = await installQrSvg();
  return (
    <main className="poster">
      <div className="poster-actions no-print"><PrintButton /></div>
      <div className="poster-brand"><Brand size={44} /></div>
      <h1>Votre horaire sur votre cellulaire</h1>
      <p className="poster-lead">Balayez le code avec l'appareil photo, puis suivez les étapes.</p>
      <div className="poster-qr" dangerouslySetInnerHTML={{ __html: svg }} />
      <p className="poster-url">{installUrl().replace(/^https?:\/\//, "")}</p>
      <ol className="poster-steps">
        <li>Ouvrez l'appareil photo et visez le code.</li>
        <li>Touchez le lien qui apparaît.</li>
        <li>Suivez les étapes pour ajouter l'app à l'écran d'accueil.</li>
      </ol>
    </main>
  );
}
