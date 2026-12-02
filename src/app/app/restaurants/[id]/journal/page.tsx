import { notFound } from "next/navigation";
import { Flash, one, type SearchParams } from "@/components/Flash";
import { listAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { requireSchedulerPage } from "@/lib/page-context";
import { isOwner } from "@/lib/permissions";
import { listSnapshots } from "@/lib/snapshots";
import { restoreCopy } from "../actions";

export default async function JournalPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const { id } = await params;
  const sp = await searchParams;
  const { ctx, restaurant } = await requireSchedulerPage(id);
  if (!isOwner(ctx)) notFound();
  const par = one(sp.par) ?? "";
  const [entries, actors, snapshots] = await Promise.all([
    listAudit(ctx, { actorUserId: par }),
    db.auditLog.findMany({ where: { restaurantId: id }, distinct: ["actorUserId"], select: { actorUserId: true, actorName: true } }),
    listSnapshots(ctx),
  ]);
  const dl = (format: string) => `/app/restaurants/${id}/journal/copie?format=${format}`;
  const time = (d: Date) => new Intl.DateTimeFormat("fr-CA", { timeZone: restaurant.timezone, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(d);

  return (
    <div className="stack">
      <Flash ok={one(sp.ok)} erreur={one(sp.erreur)} />
      <section className="card stack">
        <h2>Revenir en arrière</h2>
        <p className="muted" style={{ margin: 0 }}>
          Une copie du restaurant est faite automatiquement chaque nuit et gardée une semaine. Si un gérant a tout défait
          (horaire, équipe, postes), remettez le restaurant comme il était ce jour-là.
        </p>
        {snapshots.length === 0 ? (
          <p className="hint">La première copie sera faite cette nuit.</p>
        ) : (
          <ul className="list">
            {snapshots.map((c) => (
              <li key={c.id}>
                <details>
                  <summary>
                    <strong>{time(c.createdAt)}</strong>{" "}
                    {c.kind === "avant-retour" && <span className="chip">juste avant un retour</span>}
                  </summary>
                  <form action={restoreCopy} className="stack" style={{ marginTop: 8 }}>
                    <input type="hidden" name="restaurantId" value={id} />
                    <input type="hidden" name="snapshotId" value={c.id} />
                    <p className="hint" style={{ margin: 0 }}>
                      L'horaire, l'équipe (rôles, postes, taux), les sections, les postes, les gabarits et les réglages reviennent à cet état.
                      Les changements faits depuis sont annulés, et les personnes invitées depuis sont retirées (pas effacées).
                      Les messages, disponibilités et demandes des employés ne changent pas. Une copie de l'état actuel est faite avant, pour pouvoir annuler.
                    </p>
                    <label className="inline"><input type="checkbox" name="confirm" required /> Je veux revenir à cet état</label>
                    <div><button className="btn small" type="submit">Revenir à cet état</button></div>
                  </form>
                </details>
              </li>
            ))}
          </ul>
        )}
        <p className="hint" style={{ margin: 0 }}>
          Pour garder aussi une copie sur votre ordinateur (facultatif) : <a href={dl("json")} download>télécharger</a>.
        </p>
      </section>

      <div className="row">
        <h2 style={{ margin: 0 }}>Journal des changements</h2>
        <span className="spacer" />
        <form className="row" method="get">
          <label className="inline">Par
            <select name="par" defaultValue={par}>
              <option value="">Tout le monde</option>
              {actors.map((a) => <option key={a.actorUserId ?? "?"} value={a.actorUserId ?? ""}>{a.actorName}</option>)}
            </select>
          </label>
          <button className="btn secondary small" type="submit">Filtrer</button>
        </form>
      </div>
      <p className="hint">Tout ce que les gérants et responsables changent est noté ici : quarts, publications, équipe, sections, postes, réglages, invitations et demandes. Seul le propriétaire voit cette page.</p>
      {entries.length === 0 ? (
        <p className="muted">Rien encore.</p>
      ) : (
        <ul className="list">
          {entries.map((e) => (
            <li key={e.id}>
              <span className="hint">{time(e.createdAt)}</span>
              <div><strong>{e.actorName}</strong> {e.summary}</div>
            </li>
          ))}
        </ul>
      )}
      {entries.length >= 300 && <p className="hint">Seuls les 300 derniers changements sont affichés. La copie complète les contient tous.</p>}
    </div>
  );
}
