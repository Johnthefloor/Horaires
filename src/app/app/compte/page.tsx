import { Flash, one, type SearchParams } from "@/components/Flash";
import { PushToggle } from "@/components/PushToggle";
import { getPrefs } from "@/lib/notifications";
import { pushPublicKey } from "@/lib/push";
import { requireUser } from "@/lib/session";
import { savePrefsAction } from "./actions";

export default async function ComptePage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const user = await requireUser();
  const prefs = await getPrefs(user.id);

  return (
    <div className="stack" style={{ maxWidth: 640 }}>
      <h1>Mon compte</h1>
      <Flash ok={one(sp.ok)} erreur={one(sp.erreur)} />
      <p className="muted" style={{ margin: 0 }}>
        {user.name}
        {user.email ? ` · ${user.email}` : ""}
        {user.phone ? ` · ${user.phone}` : ""}
      </p>

      <h2>Notifications sur ce cellulaire</h2>
      <div className="card">
        <PushToggle publicKey={pushPublicKey()} />
      </div>

      <h2>Ce que je veux recevoir</h2>
      <form action={savePrefsAction} className="card stack">
        <p className="hint" style={{ margin: 0 }}>Les avis restent toujours visibles dans l'app. Choisissez en plus le courriel ou le cellulaire.</p>
        <div className="prefs-grid">
          <span />
          <strong className="hint">Cellulaire</strong>
          <strong className="hint">Courriel</strong>
          {prefs.map((p) => (
            <div key={p.category} style={{ display: "contents" }}>
              <span>{p.label}</span>
              <input type="checkbox" name={`push-${p.category}`} defaultChecked={p.push} aria-label={`${p.label} : cellulaire`} />
              <input type="checkbox" name={`email-${p.category}`} defaultChecked={p.email} aria-label={`${p.label} : courriel`} disabled={!user.email} />
            </div>
          ))}
        </div>
        {!user.email && <p className="hint" style={{ margin: 0 }}>Aucun courriel au dossier : les courriels ne peuvent pas être envoyés.</p>}
        <div><button className="btn" type="submit">Enregistrer</button></div>
      </form>
    </div>
  );
}
