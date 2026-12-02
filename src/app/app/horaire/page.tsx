import Link from "next/link";
import { Flash, one, type SearchParams } from "@/components/Flash";
import { myShifts } from "@/lib/schedule";
import { requireUser } from "@/lib/session";
import { formatDayLong, formatHours, todayIn } from "@/lib/time";
import { declareSickAction, offerReplacementAction } from "../employe-actions";

export default async function MonHorairePage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const user = await requireUser();
  const today = todayIn("America/Toronto");
  const shifts = await myShifts(user.id, today, 28);
  const next = shifts[0];
  const restaurants = [...new Map(shifts.map((s) => [s.restaurantId, s.restaurantName])).entries()];

  return (
    <div className="stack" style={{ maxWidth: 720 }}>
      <h1>Mon horaire</h1>
      <Flash ok={one(sp.ok)} erreur={one(sp.erreur)} />
      {next ? (
        <div className="next-shift stack" style={{ gap: 4 }}>
          <span style={{ fontSize: "0.85rem", opacity: 0.9 }}>Prochain quart</span>
          <strong className="cap" style={{ fontSize: "1.3rem" }}>{formatDayLong(next.date)}</strong>
          <span>{next.time} · {next.position} · {next.restaurantName}</span>
        </div>
      ) : (
        <p className="muted">Aucun quart publié dans les 4 prochaines semaines.</p>
      )}
      <div className="row">
        <Link className="btn secondary small" href="/app/calendrier">Voir mon année</Link>
          {restaurants.map(([id, name]) => (
            <Link key={id} className="btn secondary small" href={`/app/semaine/${id}`}>Horaire de l'équipe · {name}</Link>
          ))}
      </div>
      {shifts.map((s) => (
        <div key={s.id} className="shift-card" style={{ ["--pos" as string]: s.color }}>
          <div className="stack" style={{ gap: 2, flex: 1 }}>
            <strong className="cap">{formatDayLong(s.date)}</strong>
            <span>{s.time} · {s.position} · {s.restaurantName}</span>
            <span className="hint">
              {formatHours(s.hours)}
              {s.tags.length ? ` · ${s.tags.join(", ")}` : ""}
              {s.note ? ` · ${s.note}` : ""}
              {s.dayNote ? ` · Note du jour : ${s.dayNote}` : ""}
            </span>
            <details>
              <summary className="hint">Je ne peux pas faire ce quart</summary>
              <div className="row" style={{ marginTop: 8 }}>
                <form action={offerReplacementAction}>
                  <input type="hidden" name="restaurantId" value={s.restaurantId} />
                  <input type="hidden" name="shiftId" value={s.id} />
                  <button className="btn secondary small" type="submit">Demander un remplacement</button>
                </form>
                <Link className="btn secondary small" href={`/app/semaine/${s.restaurantId}?echange=${s.id}`}>Échanger avec un collègue</Link>
                <form action={declareSickAction} className="row">
                  <input type="hidden" name="restaurantId" value={s.restaurantId} />
                  <input type="hidden" name="shiftId" value={s.id} />
                  <button className="btn danger small" type="submit">Je suis malade</button>
                </form>
              </div>
            </details>
          </div>
        </div>
      ))}
      <p className="hint">Vos disponibilités se changent dans l'onglet <Link href="/app/disponibilites">Disponibilités</Link>.</p>
    </div>
  );
}
