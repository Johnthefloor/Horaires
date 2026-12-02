import Link from "next/link";
import { CopyLink } from "@/components/CopyLink";
import { Flash, one, type SearchParams } from "@/components/Flash";
import { installQrSvg, installUrl } from "@/lib/qr";
import { listPendingInvitations } from "@/lib/invitations";
import { requireSchedulerPage } from "@/lib/page-context";
import { canManageRestaurant, isOwner } from "@/lib/permissions";
import { formatPhone } from "@/lib/phone";
import { getRestaurantStructure, listTeam } from "@/lib/restaurants";
import { inviteMember, reactivateMember, saveMember } from "../actions";

const ROLE_LABEL = { MANAGER: "Gérant", SECTION_LEAD: "Responsable de section", EMPLOYEE: "Employé" } as const;

function money(cents: number | null | undefined): string {
  return cents == null ? "" : (cents / 100).toFixed(2).replace(".", ",");
}

export default async function EquipePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const { id } = await params;
  const sp = await searchParams;
  const { ctx } = await requireSchedulerPage(id);
  const [allTeam, structure, pending, qr] = await Promise.all([listTeam(ctx), getRestaurantStructure(ctx), listPendingInvitations(ctx), installQrSvg()]);
  // Les personnes retirées restent dans la liste (rien n'est effacé), après les membres actifs.
  const team = [...allTeam.filter((m) => m.active), ...allTeam.filter((m) => !m.active)];
  const install = installUrl();
  const full = canManageRestaurant(ctx);
  const manageable = structure.sections.filter((s) => s.canManage);
  const roleOptions = isOwner(ctx)
    ? (["EMPLOYEE", "SECTION_LEAD", "MANAGER"] as const)
    : full
      ? (["EMPLOYEE", "SECTION_LEAD"] as const)
      : (["EMPLOYEE"] as const);

  return (
    <div className="stack">
      <Flash ok={one(sp.ok)} erreur={one(sp.erreur)} />

      <section className="card install-card">
        <div className="install-qr" aria-label="Code QR vers la page d'installation" dangerouslySetInnerHTML={{ __html: qr }} />
        <div className="stack">
          <h2>Installer l'app sur les cellulaires</h2>
          <p className="muted">Les employés balaient ce code ou ouvrent le lien : la page les guide pour ajouter l'app à leur écran d'accueil (iPhone et Android). Après une invitation, elle s'affiche aussi d'elle-même.</p>
          <div className="copy-row">
            <code>{install}</code>
            <CopyLink url={install} />
            <Link className="btn secondary small" href="/installer/affiche" target="_blank">Affiche à imprimer</Link>
          </div>
        </div>
      </section>

      <div className="table-wrap">
        <table>
          <thead>
            <tr><th>Nom</th><th>Rôle</th><th>Postes</th><th>Contact</th><th>Taux horaire</th><th></th></tr>
          </thead>
          <tbody>
            {team.length === 0 && (
              <tr><td colSpan={6} className="muted">Personne encore. Invitez votre équipe ci-dessous.</td></tr>
            )}
            {team.map((m) => (
              <tr key={m.accessId} style={m.active ? undefined : { opacity: 0.55 }}>
                <td><strong>{m.name}</strong>{!m.active && <> <span className="chip">Retiré</span></>}</td>
                <td>
                  {ROLE_LABEL[m.role]}
                  {m.managedSections.length > 0 && <div className="hint">{m.managedSections.map((s) => s.name).join(", ")}</div>}
                </td>
                <td>
                  <div className="row" style={{ gap: 4 }}>
                    {m.positions.map((p) => (
                      <span key={p.id} className="chip"><span className="dot" style={{ background: p.color }} />{p.name}</span>
                    ))}
                  </div>
                </td>
                <td className="hint">{m.email}{m.email && m.phone ? <br /> : null}{m.phone ? formatPhone(m.phone) : null}</td>
                <td>{m.hourlyRateCents != null ? `${money(m.hourlyRateCents)} $` : ""}</td>
                <td>
                  {m.canEdit && !m.active && (
                    <form action={reactivateMember} style={{ marginBottom: 6 }}>
                      <input type="hidden" name="restaurantId" value={id} />
                      <input type="hidden" name="accessId" value={m.accessId} />
                      <button className="btn secondary small" type="submit">Réactiver</button>
                    </form>
                  )}
                  {m.canEdit && (
                    <details>
                      <summary>Modifier</summary>
                      <form action={saveMember} className="stack" style={{ marginTop: 8, minWidth: 240 }}>
                        <input type="hidden" name="restaurantId" value={id} />
                        <input type="hidden" name="accessId" value={m.accessId} />
                        <fieldset>
                          <legend>Postes</legend>
                          {manageable.map((s) => s.positions.filter((p) => !p.archived).map((p) => (
                            <label key={p.id} className="inline">
                              <input type="checkbox" name="positionIds" value={p.id} defaultChecked={m.positions.some((x) => x.id === p.id)} />
                              {p.name} <span className="hint">({s.name})</span>
                            </label>
                          )))}
                        </fieldset>
                        <label>Taux horaire ($)<input type="text" name="hourlyRate" inputMode="decimal" defaultValue={money(m.hourlyRateCents)} /></label>
                        <label className="inline"><input type="checkbox" name="active" defaultChecked={m.active} /> Actif</label>
                        <p className="hint">Décochez pour retirer la personne de l'équipe. Rien n'est effacé : son historique reste et vous pourrez la réactiver.</p>
                        <button className="btn small" type="submit">Enregistrer</button>
                      </form>
                    </details>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {pending.length > 0 && (
        <>
          <h2>Invitations en attente</h2>
          <ul className="list">
            {pending.map((inv) => (
              <li key={inv.id} className="row">
                <strong>{inv.name}</strong>
                <span className="muted">{ROLE_LABEL[inv.role]} · {inv.email ?? (inv.phone ? formatPhone(inv.phone) : "")}</span>
                <span className="spacer" />
                <span className="hint">Expire le {inv.expiresAt.toLocaleDateString("fr-CA")}</span>
              </li>
            ))}
          </ul>
        </>
      )}

      <h2>Inviter quelqu'un</h2>
      <form action={inviteMember} className="card stack">
        <input type="hidden" name="restaurantId" value={id} />
        <div className="grid-2">
          <label>Nom<input type="text" name="name" required /></label>
          <label>Rôle
            <select name="role" defaultValue="EMPLOYEE">
              {roleOptions.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
            </select>
          </label>
          <label>Courriel<input type="email" name="email" autoComplete="off" /></label>
          <label>Cellulaire<input type="tel" name="phone" placeholder="514 555-1234" autoComplete="off" /></label>
        </div>
        <p className="hint">Entrez un courriel, un cellulaire ou les deux. L'invitation part à chacun.</p>
        <fieldset>
          <legend>Postes (employés)</legend>
          <div className="row">
            {manageable.map((s) => s.positions.filter((p) => !p.archived).map((p) => (
              <label key={p.id} className="inline">
                <input type="checkbox" name="positionIds" value={p.id} /> {p.name}
              </label>
            )))}
          </div>
        </fieldset>
        {full && (
          <fieldset>
            <legend>Sections gérées (responsable de section)</legend>
            <div className="row">
              {structure.sections.map((s) => (
                <label key={s.id} className="inline"><input type="checkbox" name="sectionIds" value={s.id} /> {s.name}</label>
              ))}
            </div>
            <p className="hint">Ex. le chef gère la Cuisine; le gérant gère tout le restaurant.</p>
          </fieldset>
        )}
        <label style={{ maxWidth: 220 }}>Taux horaire ($, optionnel)<input type="text" name="hourlyRate" inputMode="decimal" placeholder="17,50" /></label>
        <button className="btn" type="submit">Envoyer l'invitation</button>
      </form>
    </div>
  );
}
