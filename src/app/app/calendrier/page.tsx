import { one, type SearchParams } from "@/components/Flash";
import { YearView } from "@/components/YearCalendar";
import { myYear } from "@/lib/calendar";
import { requireUser } from "@/lib/session";
import { todayIn } from "@/lib/time";

export default async function MonCalendrierPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const user = await requireUser();
  const asked = Number(one(sp.annee));
  const year = Number.isInteger(asked) && asked > 2000 && asked < 2100 ? asked : Number(todayIn("America/Toronto").slice(0, 4));
  const cal = await myYear(user.id, year);
  return (
    <div className="stack">
      <h1>Mon calendrier</h1>
      <YearView
        cal={cal}
        basePath="/app/calendrier"
        legend={
          <>
            <span><span className="legend-sw" style={{ background: "#8fc3b9" }} />Je travaille</span>
            <span><span className="legend-sw" style={{ boxShadow: "inset 0 -3px 0 #c26a12", background: "#fff" }} />Congé ou malade</span>
            <span><span className="legend-sw" style={{ boxShadow: "inset 0 -3px 0 #e0b070", background: "#fff" }} />Congé demandé</span>
          </>
        }
      />
    </div>
  );
}
