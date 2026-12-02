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
      <div><Link className="btn secondary small" href={`${basePath}?annee=${cal.year}`}>Voir mois par mois</Link></div>
      <div className="year-grid">
        {MONTHS.map((name, m) => {
          const first = new Date(Date.UTC(cal.year, m, 1));
          const days = new Date(Date.UTC(cal.year, m + 1, 0)).getUTCDate();
          const offset = (first.getUTCDay() + 6) % 7;
          return (
            <section key={m} className="month">
              <div className="row" style={{ justifyContent: "space-between" }}>
                <h3 className="month-name"><Link href={`${basePath}?annee=${cal.year}&mois=${m + 1}`}>{name}</Link></h3>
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

/** Un mois à la fois, avec le détail de chaque jour : pratique sur le téléphone. */
export function MonthView({ cal, month, basePath, legend }: { cal: YearCalendar; month: number; basePath: string; legend: React.ReactNode }) {
  const today = todayIn("America/Toronto");
  const prev = month === 0 ? { y: cal.year - 1, m: 11 } : { y: cal.year, m: month - 1 };
  const next = month === 11 ? { y: cal.year + 1, m: 0 } : { y: cal.year, m: month + 1 };
  const link = (y: number, m: number) => `${basePath}?annee=${y}&mois=${m + 1}`;
  const first = new Date(Date.UTC(cal.year, month, 1));
  const days = new Date(Date.UTC(cal.year, month + 1, 0)).getUTCDate();
  const offset = (first.getUTCDay() + 6) % 7;
  const dates = Array.from({ length: days }, (_, i) => `${cal.year}-${pad(month + 1)}-${pad(i + 1)}`);
  const withInfo = dates.filter((d) => cal.days[d]);
  const WD = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <div className="row">
          <Link className="btn secondary small" href={link(prev.y, prev.m)} aria-label="Mois précédent">←</Link>
          <strong style={{ fontSize: "1.2rem", minWidth: 150, textAlign: "center" }}>{MONTHS[month]} {cal.year}</strong>
          <Link className="btn secondary small" href={link(next.y, next.m)} aria-label="Mois suivant">→</Link>
        </div>
        <div className="row">
          {cal.monthHours[month] > 0 && <span className="chip chip-ok">{formatHours(cal.monthHours[month])} ce mois-ci</span>}
          <Link className="btn secondary small" href={`${basePath}?annee=${cal.year}&vue=annee`}>Voir l'année</Link>
        </div>
      </div>
      <div className="row hint">{legend}</div>
      <div className="month-big">
        {HEAD.map((h, i) => <span key={i} className="month-head" aria-hidden="true">{h}</span>)}
        {Array.from({ length: offset }, (_, i) => <span key={`e${i}`} />)}
        {dates.map((date, i) => {
          const info = cal.days[date];
          const cls = `bigday lv${info?.level ?? 0}${info?.mark ? ` mk-${info.mark}` : ""}${date === today ? " today" : ""}`;
          const body = (
            <>
              <span className="bigday-n">{i + 1}</span>
              {info && <span className="bigday-label">{info.label}</span>}
            </>
          );
          return info?.href ? <Link key={date} href={info.href} className={cls} title={info.label}>{body}</Link> : <span key={date} className={cls}>{body}</span>;
        })}
      </div>
      {withInfo.length > 0 && (
        <ul className="list">
          {withInfo.map((d) => {
            const info = cal.days[d];
            const n = Number(d.slice(8));
            const wd = WD[new Date(`${d}T00:00:00Z`).getUTCDay()];
            const content = (
              <span className="row" style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
                <span className={`daybadge lv${info.level}${info.mark ? ` mk-${info.mark}` : ""}`}>{n}</span>
                <span><strong className="cap">{wd}</strong> {n} {MONTHS[month].toLowerCase()}<br /><span className="hint">{info.label}</span></span>
              </span>
            );
            return <li key={d}>{info.href ? <Link href={info.href} style={{ textDecoration: "none", color: "inherit" }}>{content}</Link> : content}</li>;
          })}
        </ul>
      )}
    </div>
  );
}
