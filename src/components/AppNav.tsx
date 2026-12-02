"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function AppNav({ unread, pendingOffers, unreadMessages }: { unread: number; pendingOffers: number; unreadMessages: number }) {
  const pathname = usePathname();
  const items = [
    { href: "/app/horaire", label: "Mon horaire" },
    { href: "/app/demandes", label: "Demandes", badge: pendingOffers },
    { href: "/app/messages", label: "Messages", badge: unreadMessages },
    { href: "/app/disponibilites", label: "Disponibilités" },
    { href: "/app/notifications", label: "Avis", badge: unread },
    { href: "/app", label: "Restaurants", exact: true },
  ];
  return (
    <nav className="app-nav" aria-label="Navigation principale">
      {items.map((i) => {
        const active = i.exact ? pathname === i.href : pathname.startsWith(i.href);
        return (
          <Link key={i.href} href={i.href} className={active ? "active" : undefined} aria-current={active ? "page" : undefined}>
            {i.label}
            {i.badge ? <span className="badge">{i.badge}</span> : null}
          </Link>
        );
      })}
    </nav>
  );
}
