import Link from "next/link";
import type { YearCalendar } from "@/lib/calendar";
import { formatHours, todayIn } from "@/lib/time";

const MONTHS = ["Janvier", "Février", "Mars", "Avril", "Mai", "Juin", "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre"];
const HEAD = ["L", "M", "M", "J", "V", "S", "D"];

function pad(n: number) {
  return String(n).padStart(2, "0");
}

/** Douze petits mois, semaine commençant le lundi. */
export function YearView({ cal, basePath, legend }: { cal: YearCalendar; basePath: string; legend: React.ReactNode }) {
  const today = todayIn("America/Toronto");
  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <div className="row">
          <Link className="btn secondary small" href={`${basePath}?annee=${cal.year - 1}`} aria-label="Année précédente">←</Link>
          <strong style={{ fontSize: "1.2rem" }}>{cal.year}</strong>
          <Link className="btn secondary small" href={`${basePath}?annee=${cal.year + 1}`} aria-label="Année suivante">→</Link>
        </div>
        <div className="row hint">{legend}</div>
      </div>
      <div className="year-grid">
        {MONTHS.map((name, m) => {
          const first = new Date(Date.UTC(cal.year, m, 1));
          const days = new Date(Date.UTC(cal.year, m + 1, 0)).getUTCDate();
          const offset = (first.getUTCDay() + 6) % 7;
          return (
            <section key={m} className="month">
              <div className="row" style={{ justifyContent: "space-between" }}>
                <h3 className="month-name">{name}</h3>
                {cal.monthHours[m] > 0 && <span className="hint">{formatHours(cal.monthHours[m])}</span>}
              </div>
              <div className="month-days">
                {HEAD.map((h, i) => <span key={i} className="month-head" aria-hidden="true">{h}</span>)}
                {Array.from({ length: offset }, (_, i) => <span key={`e${i}`} />)}
                {Array.from({ length: days }, (_, i) => {
                  const date = `${cal.year}-${pad(m + 1)}-${pad(i + 1)}`;
                  const info = cal.days[date];
                  const cls = `day lv${info?.level ?? 0}${info?.mark ? ` mk-${info.mark}` : ""}${date === today ? " today" : ""}`;
                  const title = info ? `${i + 1} ${name.toLowerCase()} : ${info.label}` : undefined;
                  return info?.href ? (
                    <Link key={date} href={info.href} className={cls} title={title} aria-label={title}>{i + 1}</Link>
                  ) : (
                    <span key={date} className={cls} title={title}>{i + 1}</span>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
