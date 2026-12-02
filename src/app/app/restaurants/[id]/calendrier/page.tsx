import type { SearchParams } from "@/components/Flash";
import { MonthView, YearView } from "@/components/YearCalendar";
import { restaurantYear } from "@/lib/calendar";
import { calendarParams } from "@/lib/calendar-params";
import { requireSchedulerPage } from "@/lib/page-context";

export default async function CalendrierRestaurantPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const { id } = await params;
  const { ctx, restaurant } = await requireSchedulerPage(id);
  const { year, month, yearView } = calendarParams(await searchParams, restaurant.timezone);
  const cal = await restaurantYear(ctx, year);
  const base = `/app/restaurants/${id}/calendrier`;
  const legend = (
    <>
      <span><span className="legend-sw lvl1" />Peu d'heures</span>
      <span><span className="legend-sw lvl3" />Beaucoup d'heures</span>
      <span><span className="legend-sw mk-leave" />Congés</span>
      <span><span className="legend-sw mk-note" />Note du jour</span>
    </>
  );
  return yearView ? <YearView cal={cal} basePath={base} legend={legend} /> : <MonthView cal={cal} month={month} basePath={base} legend={legend} />;
}
