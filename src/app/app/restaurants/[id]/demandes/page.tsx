import { Flash, one, type SearchParams } from "@/components/Flash";
import { requireSchedulerPage } from "@/lib/page-context";
import { listForManager } from "@/lib/requests";
import { decideRequestAction } from "../../../employe-actions";

const STATUS: Record<string, string> = {
  OPEN: "Ouverte aux collègues",
  PENDING: "À décider",
  APPROVED: "Acceptée",
  REFUSED: "Refusée",
};

export default async function DemandesGerantPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const { id } = await params;
  const sp = await searchParams;
  const { ctx } = await requireSchedulerPage(id);
  const rows = await listForManager(ctx);
  const pending = rows.filter((r) => r.canDecide);
  const others = rows.filter((r) => !r.canDecide).slice(0, 40);
  const back = `/app/restaurants/${id}/demandes`;

  const item = (r: (typeof rows)[number]) => (
    <li key={r.id} className="row" style={{ justifyContent: "space-between" }}>
      <span>
        <strong>{r.label}</strong> · {r.requester}
        {r.taker && r.takerAccessId !== r.requesterAccessId ? ` → ${r.taker}` : ""} <span className="chip">{STATUS[r.status]}</span>
        <br />
        <span className="hint">{r.what}{r.reason ? ` · ${r.reason}` : ""}</span>
      </span>
      {r.canDecide && (
        <form action={decideRequestAction} className="row">
          <input type="hidden" name="restaurantId" value={id} />
          <input type="hidden" name="requestId" value={r.id} />
          <input type="hidden" name="back" value={back} />
          <button className="btn small" name="decision" value="approve" type="submit">Accepter</button>
          <button className="btn danger small" name="decision" value="refuse" type="submit">Refuser</button>
        </form>
      )}
    </li>
  );

  return (
    <div className="stack" style={{ maxWidth: 820 }}>
      <Flash ok={one(sp.ok)} erreur={one(sp.erreur)} />
      <h2 style={{ marginTop: 0 }}>À décider</h2>
      {pending.length === 0 ? <p className="muted">Aucune demande en attente.</p> : <ul className="list">{pending.map(item)}</ul>}
      <h2>Récentes</h2>
      {others.length === 0 ? <p className="muted">Rien de récent.</p> : <ul className="list">{others.map(item)}</ul>}
    </div>
  );
}
