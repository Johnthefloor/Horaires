import Link from "next/link";
import { AppNav } from "@/components/AppNav";
import { unreadCount } from "@/lib/notifications";
import { myWorkContexts } from "@/lib/page-context";
import { listOffersFor } from "@/lib/requests";
import { requireUser } from "@/lib/session";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const [unread, places] = await Promise.all([unreadCount(user.id), myWorkContexts(user.id)]);
  let pendingOffers = 0;
  for (const p of places) {
    const o = await listOffersFor(p.ctx);
    pendingOffers += o.replacements.length + o.swaps.length + o.openShifts.filter((s) => !s.alreadyAsked).length;
  }
  return (
    <>
      <header className="topbar">
        <Link href="/app/horaire" className="brand"><span className="brand-mark">H</span>Horaires</Link>
        <AppNav unread={unread} pendingOffers={pendingOffers} />
        <span className="spacer" />
        <span className="muted">{user.name}</span>
        <form action="/deconnexion" method="post">
          <button className="btn secondary small" type="submit">Se déconnecter</button>
        </form>
      </header>
      <main className="page">{children}</main>
    </>
  );
}
