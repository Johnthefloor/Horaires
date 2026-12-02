import Link from "next/link";
import { Brand } from "@/components/Brand";
import { Flash, one, type SearchParams } from "@/components/Flash";
import { formatPhone } from "@/lib/phone";
import { signupOpen } from "@/lib/restaurants";
import { loginWithCode, loginWithPassword, sendCode } from "./actions";

export default async function ConnexionPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const mode = one(sp.mode) ?? "courriel";
  const tel = one(sp.tel) ?? "";
  const canSignUp = await signupOpen();
  return (
    <main className="page narrow">
      <div className="stack">
        <div className="brand"><Brand /></div>
        <h1>Connexion</h1>
        <Flash erreur={one(sp.erreur)} ok={one(sp.ok)} />
        {mode === "courriel" && (
          <form action={loginWithPassword} className="card stack">
            <input type="hidden" name="next" value={one(sp.next) ?? "/app"} />
            <label>Courriel<input type="email" name="email" autoComplete="email" required /></label>
            <label>Mot de passe<input type="password" name="password" autoComplete="current-password" required /></label>
            <button className="btn" type="submit">Se connecter</button>
            <Link href="/connexion?mode=texto">Recevoir plutôt un code par texto</Link>
          </form>
        )}
        {mode === "texto" && (
          <form action={sendCode} className="card stack">
            <label>Numéro de cellulaire<input type="tel" name="phone" autoComplete="tel" placeholder="514 555-1234" required /></label>
            <button className="btn" type="submit">Recevoir un code</button>
            <Link href="/connexion">Utiliser plutôt mon courriel</Link>
          </form>
        )}
        {mode === "code" && (
          <form action={loginWithCode} className="card stack">
            <input type="hidden" name="phone" value={tel} />
            <p className="muted">Si ce numéro a un compte, un code a été envoyé au {formatPhone(tel)}.</p>
            <label>Code à 6 chiffres<input type="text" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" required /></label>
            <button className="btn" type="submit">Se connecter</button>
            <Link href="/connexion?mode=texto">Renvoyer un code</Link>
          </form>
        )}
        {canSignUp && <p className="muted">Nouveau propriétaire de restaurant? <Link href="/inscription">Créer un compte</Link></p>}
      </div>
    </main>
  );
}
