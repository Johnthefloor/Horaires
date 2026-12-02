"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function RestaurantTabs({ restaurantId, showSettings }: { restaurantId: string; showSettings: boolean }) {
  const pathname = usePathname();
  const base = `/app/restaurants/${restaurantId}`;
  const tabs = [
    { href: `${base}/horaire`, label: "Horaire" },
    { href: `${base}/calendrier`, label: "Calendrier" },
    { href: `${base}/demandes`, label: "Demandes" },
    { href: `${base}/equipe`, label: "Équipe" },
    { href: `${base}/postes`, label: "Sections et postes" },
    ...(showSettings ? [{ href: `${base}/reglages`, label: "Réglages" }] : []),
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
