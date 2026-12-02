import { redirect } from "next/navigation";
import { Flash, one, type SearchParams } from "@/components/Flash";
import { requireSchedulerPage } from "@/lib/page-context";
import { canManageRestaurant } from "@/lib/permissions";
import { saveSettings } from "../actions";

export default async function ReglagesPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const { id } = await params;
  const sp = await searchParams;
  const { ctx, restaurant: r } = await requireSchedulerPage(id);
  if (!canManageRestaurant(ctx)) redirect(`/app/restaurants/${id}/equipe`);
  return (
    <div className="stack">
      <Flash ok={one(sp.ok)} erreur={one(sp.erreur)} />
      <form action={saveSettings} className="card stack" style={{ maxWidth: 560 }}>
        <input type="hidden" name="restaurantId" value={id} />
        <label>Nom du restaurant<input type="text" name="name" defaultValue={r.name} required /></label>
        <label>Pas des heures dans l'horaire
          <select name="timeStepMinutes" defaultValue={String(r.timeStepMinutes)}>
            <option value="5">5 minutes</option>
            <option value="15">15 minutes</option>
            <option value="60">À l'heure</option>
          </select>
        </label>
        <label>La semaine commence le
          <select name="weekStartsOn" defaultValue={String(r.weekStartsOn)}>
            <option value="1">Lundi</option>
            <option value="0">Dimanche</option>
          </select>
        </label>
        <label>Les employés voient l'horaire
          <select name="employeeVisibility" defaultValue={r.employeeVisibility}>
            <option value="SECTION">De leur section seulement</option>
            <option value="RESTAURANT">De tout le restaurant</option>
          </select>
        </label>
        <label className="inline">
          <input type="checkbox" name="showEndTime" defaultChecked={r.showEndTime} />
          Montrer l'heure de fin des quarts aux employés
        </label>
        <p className="hint" style={{ marginTop: -8 }}>Sinon, ils voient seulement l'heure d'arrivée (utile en cuisine quand la fin est approximative).</p>
        <label className="inline">
          <input type="checkbox" name="replacementApproval" defaultChecked={r.replacementApproval} />
          Les remplacements et échanges doivent être approuvés par un gérant
        </label>
        <button className="btn" type="submit">Enregistrer</button>
      </form>
    </div>
  );
}
