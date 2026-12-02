import { Flash, one, type SearchParams } from "@/components/Flash";
import { requireSchedulerPage } from "@/lib/page-context";
import { canManageRestaurant } from "@/lib/permissions";
import { getRestaurantStructure } from "@/lib/restaurants";
import { addPosition, addSection, removeSection, savePosition, saveSection } from "../actions";

export default async function PostesPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const { id } = await params;
  const sp = await searchParams;
  const { ctx } = await requireSchedulerPage(id);
  const structure = await getRestaurantStructure(ctx);
  const full = canManageRestaurant(ctx);
  const manageableSections = structure.sections.filter((s) => s.canManage);

  return (
    <div className="stack">
      <Flash ok={one(sp.ok)} erreur={one(sp.erreur)} />
      <p className="muted">
        Les sections regroupent les postes (ex. Salle, Bar, Cuisine). Un chef ou un responsable gère seulement ses sections.
        Renommez, ajoutez ou archivez les postes selon votre restaurant.
      </p>

      {structure.sections.map((section) => (
        <section key={section.id} className="card stack" aria-labelledby={`s-${section.id}`}>
          <div className="row">
            <span className="dot" style={{ background: section.color }} />
            <h2 id={`s-${section.id}`} style={{ margin: 0 }}>{section.name}</h2>
            {!section.canManage && <span className="chip">Lecture seulement</span>}
          </div>

          {full && (
            <details>
              <summary>Modifier la section</summary>
              <div className="row" style={{ marginTop: 8, alignItems: "flex-end" }}>
                <form action={saveSection} className="row" style={{ alignItems: "flex-end" }}>
                  <input type="hidden" name="restaurantId" value={id} />
                  <input type="hidden" name="sectionId" value={section.id} />
                  <label>Nom<input type="text" name="name" defaultValue={section.name} required /></label>
                  <label>Couleur<input type="color" name="color" defaultValue={section.color} /></label>
                  <button className="btn secondary small" type="submit">Enregistrer</button>
                </form>
                {section.positions.length === 0 && (
                  <form action={removeSection}>
                    <input type="hidden" name="restaurantId" value={id} />
                    <input type="hidden" name="sectionId" value={section.id} />
                    <button className="btn danger small" type="submit">Supprimer la section</button>
                  </form>
                )}
              </div>
            </details>
          )}

          <ul className="list">
            {section.positions.length === 0 && <li className="muted">Aucun poste.</li>}
            {section.positions.map((p) => (
              <li key={p.id}>
                {section.canManage ? (
                  <form action={savePosition} className="row" style={{ alignItems: "flex-end" }}>
                    <input type="hidden" name="restaurantId" value={id} />
                    <input type="hidden" name="positionId" value={p.id} />
                    <label style={{ flex: "1 1 180px" }}>Poste<input type="text" name="name" defaultValue={p.name} required /></label>
                    <label>Couleur<input type="color" name="color" defaultValue={p.color} /></label>
                    {manageableSections.length > 1 && (
                      <label>Section
                        <select name="sectionId" defaultValue={section.id}>
                          {manageableSections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                        </select>
                      </label>
                    )}
                    <label className="inline" style={{ minHeight: 44 }}>
                      <input type="checkbox" name="archived" defaultChecked={p.archived} /> Archivé
                    </label>
                    <button className="btn secondary small" type="submit">Enregistrer</button>
                  </form>
                ) : (
                  <span className="row"><span className="dot" style={{ background: p.color }} />{p.name}{p.archived && <span className="chip">Archivé</span>}</span>
                )}
              </li>
            ))}
          </ul>

          {section.canManage && (
            <form action={addPosition} className="row" style={{ alignItems: "flex-end" }}>
              <input type="hidden" name="restaurantId" value={id} />
              <input type="hidden" name="sectionId" value={section.id} />
              <label style={{ flex: "1 1 180px" }}>Nouveau poste<input type="text" name="name" placeholder="ex. Garde-manger" required /></label>
              <label>Couleur<input type="color" name="color" defaultValue={section.color} /></label>
              <button className="btn small" type="submit">Ajouter</button>
            </form>
          )}
        </section>
      ))}

      {full && (
        <form action={addSection} className="card row" style={{ alignItems: "flex-end" }}>
          <input type="hidden" name="restaurantId" value={id} />
          <label style={{ flex: "1 1 220px" }}>Nouvelle section<input type="text" name="name" placeholder="ex. Terrasse" required /></label>
          <label>Couleur<input type="color" name="color" defaultValue="#5B6B7A" /></label>
          <button className="btn" type="submit">Ajouter la section</button>
        </form>
      )}
    </div>
  );
}
