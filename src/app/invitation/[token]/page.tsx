import Link from "next/link";
import { Brand } from "@/components/Brand";
import { Flash, one, type SearchParams } from "@/components/Flash";
import { findPendingInvitation } from "@/lib/invitations";
import { currentUser } from "@/lib/session";
import { accept } from "./actions";

const ROLE_LABEL = { MANAGER: "gérant", SECTION_LEAD: "responsable de section", EMPLOYEE: "employé" } as const;

export default async function InvitationPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: SearchParams;
}) {
  const { token } = await params;
  const sp = await searchParams;
  const invitation = await findPendingInvitation(token);
  const user = await currentUser();

  if (!invitation) {
    return (
      <main className="page narrow stack">
        <h1>Invitation non valide</h1>
        <p>Ce lien a expiré ou a déjà été utilisé. Demandez à votre gérant de vous renvoyer une invitation.</p>
        <Link href="/connexion">Aller à la connexion</Link>
      </main>
    );
  }

  return (
    <main className="page narrow">
      <div className="stack">
        <div className="brand"><Brand /></div>
        <h1>Bonjour {invitation.name}</h1>
        <p>
          Vous êtes invité à rejoindre <strong>{invitation.restaurant.name}</strong> comme {ROLE_LABEL[invitation.role]}.
        </p>
        <Flash erreur={one(sp.erreur)} />
        {user ? (
          <form action={accept} className="card stack">
            <input type="hidden" name="token" value={token} />
            <input type="hidden" name="mode" value="existant" />
            <p>Vous êtes connecté comme <strong>{user.name}</strong>. Ce restaurant sera ajouté à votre compte.</p>
            <button className="btn" type="submit">Accepter l'invitation</button>
          </form>
        ) : (
          <form action={accept} className="card stack">
            <input type="hidden" name="token" value={token} />
            <p className="muted">
              Votre identifiant : {invitation.email ?? invitation.phone}
            </p>
            <label>Choisissez un mot de passe
              <input type="password" name="password" autoComplete="new-password" minLength={8} required />
              <span className="hint">Au moins 8 caractères.</span>
            </label>
            <button className="btn" type="submit">Créer mon accès</button>
            <p className="hint">
              Vous travaillez déjà dans un autre de nos restaurants?{" "}
              <Link href={`/connexion?next=${encodeURIComponent(`/invitation/${token}`)}`}>Connectez-vous d'abord</Link>.
            </p>
          </form>
        )}
      </div>
    </main>
  );
}
