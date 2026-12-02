import Link from "next/link";
import { Brand } from "@/components/Brand";
import { AppNav } from "@/components/AppNav";
import { unreadMessagesCount } from "@/lib/conversations";
import { unreadCount } from "@/lib/notifications";
import { listRestaurantsForUser } from "@/lib/restaurants";
import { myWorkContexts } from "@/lib/page-context";
import { listOffersFor } from "@/lib/requests";
import { requireUser } from "@/lib/session";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const [unread, places, { rows: restaurants }] = await Promise.all([unreadCount(user.id), myWorkContexts(user.id), listRestaurantsForUser(user.id)]);
  const unreadMessages = await unreadMessagesCount(user.id, restaurants.map((r) => r.id));
  let pendingOffers = 0;
  for (const p of places) {
    const o = await listOffersFor(p.ctx);
    pendingOffers += o.replacements.length + o.swaps.length + o.openShifts.filter((s) => !s.alreadyAsked).length;
  }
  return (
    <>
      <header className="topbar">
        <Link href="/app/horaire" className="brand"><Brand /></Link>
        <AppNav unread={unread} pendingOffers={pendingOffers} unreadMessages={unreadMessages} />
        <span className="spacer" />
        <Link href="/app/compte" className="muted" title="Mon compte et mes notifications">{user.name}</Link>
        <form action="/deconnexion" method="post">
          <button className="btn secondary small" type="submit">Se déconnecter</button>
        </form>
      </header>
      <main className="page">{children}</main>
    </>
  );
}
