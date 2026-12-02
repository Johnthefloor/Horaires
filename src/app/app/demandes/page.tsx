import { Flash, one, type SearchParams } from "@/components/Flash";
import { myWorkContexts } from "@/lib/page-context";
import { listMyRequests, listOffersFor } from "@/lib/requests";
import { requireUser } from "@/lib/session";
import { todayIn } from "@/lib/time";
import {
  acceptSwapAction,
  cancelRequestAction,
  claimOpenShiftAction,
  requestTimeOffAction,
  takeReplacementAction,
} from "../employe-actions";

const STATUS: Record<string, string> = {
  OPEN: "Ouverte",
  PENDING: "En attente du gérant",
  APPROVED: "Acceptée",
  REFUSED: "Refusée",
  CANCELLED: "Annulée",
};

export default async function DemandesPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const user = await requireUser();
  const places = await myWorkContexts(user.id);
  const data = await Promise.all(
    places.map(async (p) => ({ ...p, offers: await listOffersFor(p.ctx), mine: await listMyRequests(p.ctx) })),
  );
  const today = todayIn("America/Toronto");

  return (
    <div className="stack" style={{ maxWidth: 760 }}>
      <h1>Demandes</h1>
      <Flash ok={one(sp.ok)} erreur={one(sp.erreur)} />
      {places.length === 0 && <p className="muted">Vous n'êtes inscrit comme employé dans aucun restaurant.</p>}

      {data.map(({ ctx, restaurant, offers, mine }) => {
        const nothing = offers.replacements.length + offers.swaps.length + offers.openShifts.length === 0;
        const hidden = <input type="hidden" name="restaurantId" value={ctx.restaurantId} />;
        return (
          <section key={ctx.restaurantId} className="stack">
            {places.length > 1 && <h2>{restaurant.name}</h2>}

            <h2 style={{ marginTop: places.length > 1 ? 0 : undefined }}>Quarts que je peux prendre</h2>
            {nothing ? (
              <p className="muted">Rien à prendre pour l'instant.</p>
            ) : (
              <ul className="list">
                {offers.swaps.map((r) => (
                  <li key={r.id} className="row" style={{ justifyContent: "space-between" }}>
                    <span><strong>Échange proposé par {r.requester}</strong><br /><span className="hint">{r.what}</span></span>
                    <span className="row">
                      <form action={acceptSwapAction}>{hidden}<input type="hidden" name="requestId" value={r.id} /><button className="btn small">Accepter</button></form>
                    </span>
                  </li>
                ))}
                {offers.replacements.map((r) => (
                  <li key={r.id} className="row" style={{ justifyContent: "space-between" }}>
                    <span><strong>{r.requester} cherche un remplaçant</strong><br /><span className="hint">{r.what}</span></span>
                    <form action={takeReplacementAction}>{hidden}<input type="hidden" name="requestId" value={r.id} /><button className="btn small">Je le prends</button></form>
                  </li>
                ))}
                {offers.openShifts.map((s) => (
                  <li key={s.id} className="row" style={{ justifyContent: "space-between" }}>
                    <span><strong>Quart à combler</strong><br /><span className="hint">{s.what}</span></span>
                    {s.alreadyAsked ? (
                      <span className="chip">Demandé</span>
                    ) : (
                      <form action={claimOpenShiftAction}>{hidden}<input type="hidden" name="shiftId" value={s.id} /><button className="btn small">Je le veux</button></form>
                    )}
                  </li>
                ))}
              </ul>
            )}

            <h2>Demander un congé</h2>
            <form action={requestTimeOffAction} className="card stack">
              {hidden}
              <div className="row">
                <label>Du<input type="date" name="startDate" min={today} required /></label>
                <label>Au (facultatif)<input type="date" name="endDate" min={today} /></label>
              </div>
              <label>Raison (facultatif)<input type="text" name="reason" maxLength={200} /></label>
              <div><button className="btn" type="submit">Envoyer la demande</button></div>
            </form>

            <h2>Mes demandes</h2>
            {mine.length === 0 ? (
              <p className="muted">Aucune demande.</p>
            ) : (
              <ul className="list">
                {mine.map((r) => (
                  <li key={r.id} className="row" style={{ justifyContent: "space-between" }}>
                    <span>
                      <strong>{r.label}</strong> <span className="chip">{STATUS[r.status]}</span>
                      <br /><span className="hint">{r.what}{r.taker && r.takerAccessId !== r.requesterAccessId ? ` · avec ${r.taker}` : ""}{r.reason ? ` · ${r.reason}` : ""}</span>
                    </span>
                    {r.requesterAccessId === ctx.accessId && (r.status === "OPEN" || r.status === "PENDING") && (
                      <form action={cancelRequestAction}>{hidden}<input type="hidden" name="requestId" value={r.id} /><button className="btn secondary small">Annuler</button></form>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
