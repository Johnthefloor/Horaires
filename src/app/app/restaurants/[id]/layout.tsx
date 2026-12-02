import Link from "next/link";
import { RestaurantTabs } from "@/components/RestaurantTabs";
import { requireSchedulerPage } from "@/lib/page-context";
import { canManageRestaurant, isOwner } from "@/lib/permissions";

export default async function RestaurantLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { ctx, restaurant } = await requireSchedulerPage(id);
  return (
    <div>
      <p><Link href="/app">← Mes restaurants</Link></p>
      <h1>{restaurant.name}</h1>
      <RestaurantTabs restaurantId={id} showSettings={canManageRestaurant(ctx)} showJournal={isOwner(ctx)} />
      {children}
    </div>
  );
}
