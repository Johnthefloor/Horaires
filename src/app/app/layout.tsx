import Link from "next/link";
import { requireUser } from "@/lib/session";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  return (
    <>
      <header className="topbar">
        <Link href="/app" className="brand"><span className="brand-mark">H</span>Horaires</Link>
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
