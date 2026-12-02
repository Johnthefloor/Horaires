import { notFound } from "next/navigation";
import { one, type SearchParams } from "@/components/Flash";
import { listAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { requireSchedulerPage } from "@/lib/page-context";
import { isOwner } from "@/lib/permissions";

export default async function JournalPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const { id } = await params;
  const sp = await searchParams;
  const { ctx, restaurant } = await requireSchedulerPage(id);
  if (!isOwner(ctx)) notFound();
  const par = one(sp.par) ?? "";
  const [entries, actors] = await Promise.all([
    listAudit(ctx, { actorUserId: par }),
    db.auditLog.findMany({ where: { restaurantId: id }, distinct: ["actorUserId"], select: { actorUserId: true, actorName: true } }),
  ]);
  const dl = (format: string) => `/app/restaurants/${id}/journal/copie?format=${format}`;
  const time = (d: Date) => new Intl.DateTimeFormat("fr-CA", { timeZone: restaurant.timezone, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(d);

  return (
    <div className="stack">
      <section className="card stack">
        <h2>Copie de sauvegarde</h2>
        <p className="muted">
          Gardez une copie de votre restaurant sur votre ordinateur : équipe (même les personnes retirées), coordonnées, postes, taux horaires,
          horaires, gabarits, disponibilités, demandes et ce journal. Le serveur fait aussi une sauvegarde chaque nuit, gardée 14 jours.
        </p>
        <div className="row">
          <a className="btn" href={dl("json")} download>Télécharger la copie complète</a>
          <a className="btn secondary" href={dl("equipe")} download>Équipe (Excel)</a>
          <a className="btn secondary" href={dl("journal")} download>Journal (Excel)</a>
        </div>
        <p className="hint">Conseil : téléchargez la copie complète une fois par mois, et avant de retirer un gérant.</p>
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
