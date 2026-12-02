import Link from "next/link";
import { Flash, one, type SearchParams } from "@/components/Flash";
import { listConversations, restaurantPeople } from "@/lib/conversations";
import { listRestaurantsForUser } from "@/lib/restaurants";
import { requireUser } from "@/lib/session";
import { openDirectAction } from "./actions";

const fmt = new Intl.DateTimeFormat("fr-CA", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "America/Toronto" });

export default async function MessagesPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const user = await requireUser();
  const { rows: restaurants } = await listRestaurantsForUser(user.id);
  const ids = restaurants.map((r) => r.id);
  const [conversations, people] = await Promise.all([
    listConversations(user.id, ids),
    Promise.all(restaurants.map(async (r) => ({ restaurant: r, people: (await restaurantPeople(r.id)).filter((p) => p.userId !== user.id) }))),
  ]);
  const many = restaurants.length > 1;

  return (
    <div className="stack" style={{ maxWidth: 720 }}>
      <h1>Messages</h1>
      <Flash erreur={one(sp.erreur)} />

      <form action={openDirectAction} className="card row" style={{ alignItems: "flex-end" }}>
        <label style={{ flex: "1 1 240px" }}>
          Écrire à
          <select name="person" required defaultValue="">
            <option value="" disabled>Choisir une personne</option>
            {people.map(({ restaurant, people }) => (
              <optgroup key={restaurant.id} label={restaurant.name}>
                {people.map((p) => (
                  <option key={p.userId} value={`${restaurant.id}:${p.userId}`}>{p.name} · {p.role}</option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <button className="btn" type="submit">Ouvrir</button>
      </form>

      {conversations.length === 0 ? (
        <p className="muted">Aucune conversation.</p>
      ) : (
        <ul className="list">
          {conversations.map((c) => (
            <li key={c.id}>
              <Link href={`/app/messages/${c.id}`} className="conv-link">
                <span className="stack" style={{ gap: 2, minWidth: 0, flex: 1 }}>
                  <span>
                    <strong>{c.title}</strong>
                    {c.kind !== "DIRECT" && <span className="chip" style={{ marginLeft: 6 }}>Groupe</span>}
                    {many && <span className="hint"> · {c.restaurantName}</span>}
                  </span>
                  <span className="hint conv-preview">
                    {c.last ? `${c.last.mine ? "Vous" : c.last.author} : ${c.last.body}` : "Aucun message pour l'instant"}
                  </span>
                </span>
                <span className="stack" style={{ gap: 4, alignItems: "flex-end" }}>
                  {c.last && <span className="hint">{fmt.format(c.last.at)}</span>}
                  {c.unread > 0 && <span className="badge">{c.unread}</span>}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
