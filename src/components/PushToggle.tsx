"use client";

import { useEffect, useState } from "react";
import { subscribePushAction, unsubscribePushAction } from "@/app/app/compte/actions";

type State = "loading" | "unsupported" | "ios-install" | "denied" | "off" | "on" | "no-key";

function keyToBytes(base64: string) {
  const pad = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/** Active ou coupe les notifications sur cet appareil. */
export function PushToggle({ publicKey }: { publicKey: string | null }) {
  const [state, setState] = useState<State>("loading");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
      const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone;
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) return setState(ios && !standalone ? "ios-install" : "unsupported");
      if (!publicKey) return setState("no-key");
      if (Notification.permission === "denied") return setState("denied");
      const reg = await navigator.serviceWorker.register("/sw.js");
      const sub = await reg.pushManager.getSubscription();
      setState(sub ? "on" : "off");
    })().catch(() => setState("unsupported"));
  }, [publicKey]);

  async function enable() {
    setBusy(true);
    setError(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setState(permission === "denied" ? "denied" : "off");
        return;
      }
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyToBytes(publicKey!) });
      const json = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
      const res = await subscribePushAction(json);
      setState(res.ok ? "on" : "off");
      if (!res.ok) setError("L'activation n'a pas fonctionné. Réessayez.");
    } catch {
      setError("L'activation n'a pas fonctionné. Réessayez.");
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration("/sw.js");
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await unsubscribePushAction(sub.endpoint);
        await sub.unsubscribe();
      }
      setState("off");
    } finally {
      setBusy(false);
    }
  }

  const text: Record<State, string> = {
    loading: "Vérification…",
    unsupported: "Ce navigateur ne permet pas les notifications.",
    "ios-install": "Sur iPhone : touchez Partager, puis « Sur l'écran d'accueil ». Ouvrez ensuite l'app Horaires depuis l'écran d'accueil et revenez ici.",
    denied: "Les notifications sont bloquées pour ce site. Autorisez-les dans les réglages du navigateur.",
    off: "Les notifications ne sont pas activées sur cet appareil.",
    on: "Les notifications sont activées sur cet appareil.",
    "no-key": "Les notifications sur le cellulaire ne sont pas encore configurées sur le serveur.",
  };

  return (
    <div className="stack" style={{ gap: 8 }}>
      <p style={{ margin: 0 }}>{text[state]}</p>
      {error && <p role="alert" className="flash error">{error}</p>}
      {state === "off" && <div><button className="btn" type="button" onClick={enable} disabled={busy}>Activer sur cet appareil</button></div>}
      {state === "on" && <div><button className="btn secondary small" type="button" onClick={disable} disabled={busy}>Désactiver sur cet appareil</button></div>}
    </div>
  );
}
