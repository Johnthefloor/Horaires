import { one, type SearchParams } from "@/components/Flash";
import { YearView } from "@/components/YearCalendar";
import { restaurantYear } from "@/lib/calendar";
import { requireSchedulerPage } from "@/lib/page-context";
import { todayIn } from "@/lib/time";

export default async function CalendrierRestaurantPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const { id } = await params;
  const sp = await searchParams;
  const { ctx, restaurant } = await requireSchedulerPage(id);
  const asked = Number(one(sp.annee));
  const year = Number.isInteger(asked) && asked > 2000 && asked < 2100 ? asked : Number(todayIn(restaurant.timezone).slice(0, 4));
  const cal = await restaurantYear(ctx, year);
  return (
    <YearView
      cal={cal}
      basePath={`/app/restaurants/${id}/calendrier`}
      legend={
        <>
          <span><span className="legend-sw" style={{ background: "#d3e7e3" }} />Peu d'heures</span>
          <span><span className="legend-sw" style={{ background: "var(--accent)" }} />Beaucoup d'heures</span>
          <span><span className="legend-sw" style={{ boxShadow: "inset 0 -3px 0 #c26a12", background: "#fff" }} />Congés</span>
          <span><span className="legend-sw" style={{ boxShadow: "inset 0 -3px 0 #b08a1a", background: "#fff" }} />Note du jour</span>
        </>
      }
    />
  );
}
