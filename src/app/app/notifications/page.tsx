import Link from "next/link";
import { listNotifications } from "@/lib/notifications";
import { requireUser } from "@/lib/session";
import { markNotificationsReadAction } from "../employe-actions";

export default async function NotificationsPage() {
  const user = await requireUser();
  const items = await listNotifications(user.id, 50);
  const unread = items.some((n) => !n.readAt);
  const fmt = new Intl.DateTimeFormat("fr-CA", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Toronto" });
  return (
    <div className="stack" style={{ maxWidth: 640 }}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h1 style={{ margin: 0 }}>Avis</h1>
        {unread && (
          <form action={markNotificationsReadAction}>
            <button className="btn secondary small" type="submit">Tout marquer comme lu</button>
          </form>
        )}
      </div>
      {items.length === 0 ? (
        <p className="muted">Aucun avis.</p>
      ) : (
        <ul className="list">
          {items.map((n) => (
            <li key={n.id} style={{ fontWeight: n.readAt ? 400 : 700 }}>
              {n.link ? <Link href={n.link}>{n.text}</Link> : n.text}
              <br />
              <span className="hint">{fmt.format(n.createdAt)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
