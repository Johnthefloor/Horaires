import type { Metadata } from "next";
import { Brand } from "@/components/Brand";
import { InstallApp } from "@/components/InstallApp";
import { currentUser } from "@/lib/session";

export const metadata: Metadata = { title: "Installer Brigade" };

export default async function InstallerPage({ searchParams }: { searchParams: Promise<{ bienvenue?: string }> }) {
  const sp = await searchParams;
  const user = await currentUser();
  const next = user ? "/app" : "/connexion";
  return (
    <main className="page narrow">
      <div className="stack">
        <div className="brand"><Brand /></div>
        {sp.bienvenue ? <div className="flash ok">Bienvenue dans l'équipe! Votre accès est créé.</div> : null}
        <h1>Installez l'app sur votre cellulaire</h1>
        <p>Votre horaire toujours à portée de main, avec les avis quand il change. C'est gratuit et ça prend 10 secondes.</p>
        <InstallApp next={next} />
      </div>
    </main>
  );
}
