"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function RestaurantTabs({ restaurantId, showSettings, showJournal = false }: { restaurantId: string; showSettings: boolean; showJournal?: boolean }) {
  const pathname = usePathname();
  const base = `/app/restaurants/${restaurantId}`;
  const tabs = [
    { href: `${base}/horaire`, label: "Horaire" },
    { href: `${base}/calendrier`, label: "Calendrier" },
    { href: `${base}/demandes`, label: "Demandes" },
    { href: `${base}/equipe`, label: "Équipe" },
    { href: `${base}/postes`, label: "Sections et postes" },
    ...(showSettings ? [{ href: `${base}/reglages`, label: "Réglages" }] : []),
    ...(showJournal ? [{ href: `${base}/journal`, label: "Journal et copies" }] : []),
  ];
  return (
    <nav className="tabs" aria-label="Gestion du restaurant">
      {tabs.map((t) => (
        <Link key={t.href} href={t.href} className={pathname.startsWith(t.href) ? "active" : undefined}
          aria-current={pathname.startsWith(t.href) ? "page" : undefined}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
