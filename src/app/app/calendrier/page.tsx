import type { SearchParams } from "@/components/Flash";
import { MonthView, YearView } from "@/components/YearCalendar";
import { myYear } from "@/lib/calendar";
import { calendarParams } from "@/lib/calendar-params";
import { requireUser } from "@/lib/session";

export default async function MonCalendrierPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requireUser();
  const { year, month, yearView } = calendarParams(await searchParams, "America/Toronto");
  const cal = await myYear(user.id, year);
  const legend = (
    <>
      <span><span className="legend-sw lvl2" />Je travaille</span>
      <span><span className="legend-sw mk-leave" />Congé ou malade</span>
      <span><span className="legend-sw mk-pending" />Congé demandé</span>
    </>
  );
  return (
    <div className="stack">
      <h1>Mon calendrier</h1>
      {yearView ? <YearView cal={cal} basePath="/app/calendrier" legend={legend} /> : <MonthView cal={cal} month={month} basePath="/app/calendrier" legend={legend} />}
    </div>
  );
}
