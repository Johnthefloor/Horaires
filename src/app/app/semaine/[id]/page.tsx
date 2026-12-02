import Link from "next/link";
import { notFound } from "next/navigation";
import { Flash, one, type SearchParams } from "@/components/Flash";
import { loadRestaurantContext } from "@/lib/permissions";
import { teamWeek } from "@/lib/schedule";
import { requireUser } from "@/lib/session";
import { formatDayLong, formatDayShort, isDateStr, todayIn } from "@/lib/time";
import { proposeSwapAction } from "../../employe-actions";

export default async function SemaineEquipePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await requireUser();
  const ctx = await loadRestaurantContext(user.id, id);
  if (!ctx) notFound();
  const asked = one(sp.semaine);
  const swapFrom = one(sp.echange);
  const week = await teamWeek(ctx, asked && isDateStr(asked) ? asked : todayIn("America/Toronto"));
  const qs = (s: string) => `?semaine=${s}${swapFrom ? `&echange=${swapFrom}` : ""}`;

  return (
    <div className="stack" style={{ maxWidth: 760 }}>
      <h1>Horaire de l'équipe · {week.restaurantName}</h1>
      <Flash ok={one(sp.ok)} erreur={one(sp.erreur)} />
      <div className="row">
        <Link className="btn secondary small" href={qs(week.prevWeek)} aria-label="Semaine précédente">←</Link>
        <strong>Semaine du {formatDayShort(week.start)}</strong>
        <Link className="btn secondary small" href={qs(week.nextWeek)} aria-label="Semaine suivante">→</Link>
        <span className="hint">{week.visibility === "SECTION" ? "Votre section" : "Tout le restaurant"}</span>
      </div>
      {swapFrom && (
        <p className="flash ok">Choisissez le quart d'un collègue à échanger contre le vôtre. <Link href="/app/horaire">Annuler</Link></p>
      )}
      {week.days.map((d) => (
        <div key={d.date} className="day-block">
          <div className="row">
            <strong className="cap">{formatDayLong(d.date)}</strong>
            {d.note && <span className="chip">{d.note}</span>}
          </div>
          {d.shifts.length === 0 && <p className="hint" style={{ margin: "4px 0 0" }}>Personne à l'horaire.</p>}
          {d.shifts.map((s) => (
            <div key={s.id} className={`day-row ${s.mine ? "mine" : ""}`}>
              <span className="row" style={{ gap: 6 }}><span className="dot" style={{ background: s.color }} />{s.name}{s.mine ? " (moi)" : ""}</span>
              <span>{s.position}</span>
              <span className="row" style={{ justifyContent: "space-between" }}>
                {s.time}
                {swapFrom && !s.mine && !s.open && (
                  <form action={proposeSwapAction}>
                    <input type="hidden" name="restaurantId" value={id} />
                    <input type="hidden" name="shiftId" value={swapFrom} />
                    <input type="hidden" name="targetShiftId" value={s.id} />
                    <input type="hidden" name="back" value="/app/demandes" />
                    <button className="btn secondary small" type="submit">Proposer</button>
                  </form>
                )}
              </span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
