import Link from "next/link";
import { Flash, one, type SearchParams } from "@/components/Flash";
import { listRestaurantsForUser } from "@/lib/restaurants";
import { requireUser } from "@/lib/session";
import { addRestaurant } from "./actions";

const ROLE_LABEL = { OWNER: "Propriétaire", MANAGER: "Gérant", SECTION_LEAD: "Responsable de section", EMPLOYEE: "Employé" } as const;

export default async function AppHome({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const user = await requireUser();
  const { rows, ownedOrgIds } = await listRestaurantsForUser(user.id);
  return (
    <div className="stack">
      <h1>Mes restaurants</h1>
      <Flash ok={one(sp.ok)} erreur={one(sp.erreur)} />
      {rows.length === 0 ? (
        <p className="muted">Aucun restaurant pour l'instant.</p>
      ) : (
        <ul className="list">
          {rows.map((r) => (
            <li key={r.id} id={`r-${r.id}`} className="row">
              <div className="stack" style={{ gap: 2 }}>
                <strong>{r.name}</strong>
                <span className="muted">{ROLE_LABEL[r.role]} · {r.orgName}</span>
              </div>
              <span className="spacer" />
              {r.role === "EMPLOYEE" ? (
                <span className="hint">Votre horaire arrive à l'étape suivante.</span>
              ) : (
                <Link className="btn secondary small" href={`/app/restaurants/${r.id}/equipe`}>Gérer</Link>
              )}
            </li>
          ))}
        </ul>
      )}
      {ownedOrgIds.map((orgId) => (
        <form key={orgId} action={addRestaurant} className="card row">
          <input type="hidden" name="orgId" value={orgId} />
          <label style={{ flex: "1 1 240px" }}>Ajouter un restaurant
            <input type="text" name="name" placeholder="Sève et Boucane" required />
          </label>
          <button className="btn" type="submit" style={{ alignSelf: "flex-end" }}>Ajouter</button>
        </form>
      ))}
    </div>
  );
}
