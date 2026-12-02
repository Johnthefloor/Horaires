"use client";

import { useEffect, useState } from "react";

type BIPEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
type Kind = "loading" | "installed" | "inapp" | "ios" | "ios-other" | "android" | "desktop";

function detect(): Kind {
  const ua = navigator.userAgent;
  const standalone =
    window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
  if (standalone) return "installed";
  if (/FBAN|FBAV|FB_IAB|Instagram|Messenger|Line\/|Snapchat|TikTok|wv\)/i.test(ua)) return "inapp";
  const ios = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  if (ios) return /CriOS|FxiOS|EdgiOS/i.test(ua) ? "ios-other" : "ios";
  if (/Android/i.test(ua)) return "android";
  return "desktop";
}

function ShareIcon() {
  return (
    <svg className="inst-ico" viewBox="0 0 24 24" aria-label="Partager" role="img">
      <path d="M12 3v12M7.5 7.5 12 3l4.5 4.5M5 11v9h14v-9" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function InstallApp({ next }: { next: string }) {
  const [kind, setKind] = useState<Kind>("loading");
  const [prompt, setPrompt] = useState<BIPEvent | null>(null);
  const [done, setDone] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setKind(detect());
    navigator.serviceWorker?.register("/sw.js").catch(() => {});
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setPrompt(e as BIPEvent);
    };
    const onInstalled = () => setDone(true);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  async function install() {
    if (!prompt) return;
    await prompt.prompt();
    const { outcome } = await prompt.userChoice;
    if (outcome === "accepted") setDone(true);
    setPrompt(null);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
    } catch {}
  }

  if (kind === "loading") return <div className="card inst"><p className="muted">Un instant…</p></div>;

  if (kind === "installed" || done) {
    return (
      <div className="card inst stack">
        <p className="inst-big">✓ L'app est installée.</p>
        <p>Vous la trouverez sur votre écran d'accueil, avec l'icône Horaires.</p>
        <a className="btn" href={next}>Continuer</a>
      </div>
    );
  }

  if (kind === "inapp") {
    return (
      <div className="card inst stack">
        <p className="inst-big">Ouvrez cette page dans votre navigateur</p>
        <p>Vous êtes dans Messenger, Facebook ou Instagram, qui ne permettent pas d'installer une app.</p>
        <ol className="inst-steps">
          <li>Touchez les <strong>⋯</strong> (en haut ou en bas de l'écran).</li>
          <li>Choisissez <strong>« Ouvrir dans le navigateur »</strong> (ou « Ouvrir dans Safari / Chrome »).</li>
        </ol>
        <button type="button" className="btn secondary" onClick={copy}>{copied ? "Lien copié ✓" : "Copier le lien"}</button>
      </div>
    );
  }

  if (kind === "android") {
    return (
      <div className="card inst stack">
        {prompt ? (
          <>
            <button type="button" className="btn inst-btn" onClick={install}>Installer l'app</button>
            <p className="hint">Un seul toucher. L'icône Horaires apparaîtra sur votre écran d'accueil.</p>
          </>
        ) : (
          <ol className="inst-steps">
            <li>Dans Chrome, touchez le menu <strong>⋮</strong> en haut à droite.</li>
            <li>Choisissez <strong>« Installer l'application »</strong> ou <strong>« Ajouter à l'écran d'accueil »</strong>.</li>
            <li>Confirmez avec <strong>« Installer »</strong>.</li>
          </ol>
        )}
        <a href={next}>Plus tard, continuer dans le navigateur</a>
      </div>
    );
  }

  if (kind === "ios" || kind === "ios-other") {
    return (
      <div className="card inst stack">
        <ol className="inst-steps">
          <li>
            Touchez le bouton <strong>Partager</strong> <ShareIcon />{" "}
            {kind === "ios" ? "en bas de l'écran (ou en haut sur iPad)." : "dans la barre d'adresse."}
          </li>
          <li>Glissez vers le bas et choisissez <strong>« Sur l'écran d'accueil »</strong>.</li>
          <li>Touchez <strong>« Ajouter »</strong> en haut à droite.</li>
        </ol>
        <p className="hint">Ensuite, ouvrez Horaires depuis votre écran d'accueil. Les notifications fonctionnent seulement ainsi sur iPhone.</p>
        <a href={next}>Plus tard, continuer dans le navigateur</a>
      </div>
    );
  }

  return (
    <div className="card inst stack">
      {prompt ? (
        <button type="button" className="btn inst-btn" onClick={install}>Installer l'app sur cet ordinateur</button>
      ) : (
        <p>Sur ordinateur, l'app fonctionne directement dans le navigateur. Pour l'installer sur votre cellulaire, ouvrez cette page sur le cellulaire ou balayez le code QR affiché au restaurant.</p>
      )}
      <a className="btn secondary" href={next}>Continuer</a>
    </div>
  );
}
