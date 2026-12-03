import Link from "next/link";
import { cookies } from "next/headers";
import { INVITE_LINK_COOKIE, readInviteLink } from "@/lib/invite-link";
import { CopyLink } from "@/components/CopyLink";
import { Flash, one, type SearchParams } from "@/components/Flash";
import { installQrSvg, installUrl } from "@/lib/qr";
import { listPendingInvitations } from "@/lib/invitations";
import { requireSchedulerPage } from "@/lib/page-context";
import { canManageRestaurant, isOwner } from "@/lib/permissions";
import { formatPhone } from "@/lib/phone";
import { getRestaurantStructure, listTeam } from "@/lib/restaurants";
import { inviteLink, inviteMember, reactivateMember, removeInvitation, saveInvitation, saveMember, saveMemberContact, testEmail } from "../actions";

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
  const lastLink = readInviteLink((await cookies()).get(INVITE_LINK_COOKIE)?.value);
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

      {lastLink && (
        <section className="card stack" style={{ gap: 8 }}>
          <strong>Lien d'invitation de {lastLink.name}</strong>
          <p className="hint" style={{ margin: 0 }}>Vous pouvez aussi l'envoyer vous-même par texto ou Messenger. Il est personnel : ne l'envoyez qu'à cette personne.</p>
          <div className="row">
            <input type="text" readOnly value={lastLink.url} style={{ flex: 1, minWidth: 0 }} aria-label="Lien d'invitation" />
            <CopyLink url={lastLink.url} />
          </div>
        </section>
      )}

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
                      {(isOwner(ctx) || (full && m.role !== "MANAGER") || m.role === "EMPLOYEE") && (
                        <form action={saveMemberContact} className="stack" style={{ marginTop: 12, minWidth: 240, borderTop: "1px solid var(--line)", paddingTop: 12 }}>
                          <input type="hidden" name="restaurantId" value={id} />
                          <input type="hidden" name="accessId" value={m.accessId} />
                          <strong>Coordonnées</strong>
                          <label>Nom<input type="text" name="name" defaultValue={m.name} required /></label>
                          <label>Courriel<input type="email" name="email" defaultValue={m.email ?? ""} autoComplete="off" /></label>
                          <label>Cellulaire<input type="tel" name="phone" defaultValue={m.phone ? formatPhone(m.phone) : ""} autoComplete="off" /></label>
                          <p className="hint">La personne est avertie à son ancienne adresse si vous la changez.</p>
                          <button className="btn secondary small" type="submit">Corriger les coordonnées</button>
                        </form>
                      )}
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
              <li key={inv.id} className="stack" style={{ gap: 6 }}>
                <div className="row">
                  <strong>{inv.name}</strong>
                  <span className="muted">{ROLE_LABEL[inv.role]} · {[inv.email, inv.phone ? formatPhone(inv.phone) : null].filter(Boolean).join(" · ")}</span>
                  <span className="spacer" />
                  {inv.expiresAt < new Date() ? <span className="chip">Expirée</span> : <span className="hint">Expire le {inv.expiresAt.toLocaleDateString("fr-CA")}</span>}
                </div>
                <details>
                  <summary>Corriger, renvoyer ou copier le lien</summary>
                  <form action={saveInvitation} className="stack" style={{ marginTop: 8, maxWidth: 520 }}>
                    <input type="hidden" name="restaurantId" value={id} />
                    <input type="hidden" name="invitationId" value={inv.id} />
                    <div className="grid-2">
                      <label>Nom<input type="text" name="name" defaultValue={inv.name} required /></label>
                      <label>Taux horaire ($)<input type="text" name="hourlyRate" inputMode="decimal" defaultValue={money(inv.hourlyRateCents)} /></label>
                      <label>Courriel<input type="email" name="email" defaultValue={inv.email ?? ""} autoComplete="off" /></label>
                      <label>Cellulaire<input type="tel" name="phone" defaultValue={inv.phone ? formatPhone(inv.phone) : ""} autoComplete="off" /></label>
                    </div>
                    <fieldset>
                      <legend>Postes</legend>
                      <div className="row">
                        {manageable.map((s) => s.positions.filter((p) => !p.archived).map((p) => (
                          <label key={p.id} className="inline">
                            <input type="checkbox" name="positionIds" value={p.id} defaultChecked={inv.positionIds.includes(p.id)} /> {p.name}
                          </label>
                        )))}
                      </div>
                    </fieldset>
                    <p className="hint">Un nouveau lien part à la bonne adresse. L'ancien lien ne fonctionne plus.</p>
                    <div className="row">
                      <button className="btn small" type="submit">Corriger et renvoyer</button>
                    </div>
                  </form>
                  <form action={inviteLink} style={{ marginTop: 8 }}>
                    <input type="hidden" name="restaurantId" value={id} />
                    <input type="hidden" name="invitationId" value={inv.id} />
                    <button className="btn secondary small" type="submit">Obtenir le lien à envoyer moi-même</button>
                    <p className="hint">Pour l'envoyer par texto ou Messenger si le courriel n'arrive pas. L'ancien lien ne fonctionne plus.</p>
                  </form>
                  <form action={removeInvitation} style={{ marginTop: 8 }}>
                    <input type="hidden" name="restaurantId" value={id} />
                    <input type="hidden" name="invitationId" value={inv.id} />
                    <button className="btn secondary small" type="submit">Annuler l'invitation</button>
                  </form>
                </details>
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

      <details>
        <summary>Un courriel n'arrive pas?</summary>
        <form action={testEmail} className="stack" style={{ marginTop: 8, maxWidth: 520 }}>
          <input type="hidden" name="restaurantId" value={id} />
          <p className="hint" style={{ margin: 0 }}>Envoyez-vous un courriel d'essai : l'app affiche la réponse exacte du service d'envoi. Pensez aussi à regarder dans les indésirables.</p>
          <div className="row"><button className="btn secondary small" type="submit">M'envoyer un courriel d'essai</button></div>
        </form>
      </details>
    </div>
  );
}
