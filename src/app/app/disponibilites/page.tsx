import { Flash, one, type SearchParams } from "@/components/Flash";
import { getAvailability } from "@/lib/schedule";
import { requireUser } from "@/lib/session";
import { formatDayLong, todayIn, WEEKDAYS_FR } from "@/lib/time";
import { addAvailabilityExceptionAction, deleteAvailabilityExceptionAction, saveWeeklyAvailabilityAction } from "../employe-actions";

export default async function DisponibilitesPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const user = await requireUser();
  const { weekly, exceptions } = await getAvailability(user.id);
  // Lundi d'abord, comme dans la grille.
  const order = [1, 2, 3, 4, 5, 6, 0];

  return (
    <div className="stack" style={{ maxWidth: 640 }}>
      <h1>Mes disponibilités</h1>
      <Flash ok={one(sp.ok)} erreur={one(sp.erreur)} />
      <p className="muted">Cochez quand vous pouvez travailler. Vos gérants le voient en préparant l'horaire. Le soir commence à 16 h.</p>

      <form action={saveWeeklyAvailabilityAction} className="card stack">
        <div className="avail-grid">
          <span />
          <strong className="hint">Jour</strong>
          <strong className="hint">Soir</strong>
          {order.map((d) => (
            <div key={d} style={{ display: "contents" }}>
              <span className="cap">{WEEKDAYS_FR[d]}</span>
              <label className="inline"><input type="checkbox" name={`day-${d}`} defaultChecked={weekly[d].day} aria-label={`${WEEKDAYS_FR[d]} jour`} /> Disponible</label>
              <label className="inline"><input type="checkbox" name={`evening-${d}`} defaultChecked={weekly[d].evening} aria-label={`${WEEKDAYS_FR[d]} soir`} /> Disponible</label>
            </div>
          ))}
        </div>
        <div><button className="btn" type="submit">Enregistrer</button></div>
      </form>

      <h2>Exceptions</h2>
      <p className="muted">Pour une date précise (rendez-vous, examen, vacances d'un jour).</p>
      <form action={addAvailabilityExceptionAction} className="card stack">
        <div className="row">
          <label>Date<input type="date" name="date" min={todayIn("America/Toronto")} required /></label>
          <label className="inline"><input type="checkbox" name="day" /> Disponible le jour</label>
          <label className="inline"><input type="checkbox" name="evening" /> Disponible le soir</label>
        </div>
        <label>Note (facultatif)<input type="text" name="note" maxLength={120} /></label>
        <div><button className="btn secondary" type="submit">Ajouter</button></div>
      </form>
      {exceptions.length > 0 && (
        <ul className="list">
          {exceptions.map((e) => (
            <li key={e.id} className="row" style={{ justifyContent: "space-between" }}>
              <span>
                <strong className="cap">{formatDayLong(e.date)}</strong>
                <br />
                <span className="hint">
                  {e.day && e.evening ? "Disponible toute la journée" : e.day ? "Jour seulement" : e.evening ? "Soir seulement" : "Pas disponible"}
                  {e.note ? ` · ${e.note}` : ""}
                </span>
              </span>
              <form action={deleteAvailabilityExceptionAction}>
                <input type="hidden" name="id" value={e.id} />
                <button className="btn secondary small" type="submit">Retirer</button>
              </form>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
