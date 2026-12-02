import Link from "next/link";
import { Flash, one, type SearchParams } from "@/components/Flash";
import { signupOpen } from "@/lib/restaurants";
import { signUp } from "./actions";

export default async function InscriptionPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  if (!(await signupOpen())) {
    return (
      <main className="page narrow">
        <div className="stack">
          <div className="brand"><span className="brand-mark">H</span>Horaires</div>
          <h1>Inscriptions fermées</h1>
          <p className="muted">Pour avoir accès, demandez une invitation à votre gérant. Elle arrivera par courriel ou par texto.</p>
          <p><Link className="btn" href="/connexion">Se connecter</Link></p>
        </div>
      </main>
    );
  }
  return (
    <main className="page narrow">
      <div className="stack">
        <div className="brand"><span className="brand-mark">H</span>Horaires</div>
        <h1>Créer le compte de votre entreprise</h1>
        <p className="muted">Vous serez le propriétaire. Vous inviterez ensuite vos gérants, vos chefs et vos employés.</p>
        <Flash erreur={one(sp.erreur)} />
        <form action={signUp} className="card stack">
          <label>Votre nom<input type="text" name="ownerName" autoComplete="name" required /></label>
          <label>Nom de l'entreprise<input type="text" name="orgName" placeholder="Groupe Lajoie" required /></label>
          <label>Premier restaurant<input type="text" name="restaurantName" placeholder="Bâtiment B" required /></label>
          <label>Courriel<input type="email" name="email" autoComplete="email" required /></label>
          <label>Mot de passe<input type="password" name="password" autoComplete="new-password" minLength={8} required />
            <span className="hint">Au moins 8 caractères.</span></label>
          <button className="btn" type="submit">Créer le compte</button>
        </form>
        <p className="muted">Déjà un compte? <Link href="/connexion">Se connecter</Link></p>
      </div>
    </main>
  );
}
