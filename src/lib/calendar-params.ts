import { todayIn } from "./time";

type SP = { [key: string]: string | string[] | undefined };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Lit ?annee=, ?mois= et ?vue=annee. Par défaut : le mois en cours. */
export function calendarParams(sp: SP, timezone: string) {
  const today = todayIn(timezone);
  const y = Number(one(sp.annee));
  const m = Number(one(sp.mois));
  const year = Number.isInteger(y) && y > 2000 && y < 2100 ? y : Number(today.slice(0, 4));
  const month = Number.isInteger(m) && m >= 1 && m <= 12 ? m - 1 : year === Number(today.slice(0, 4)) ? Number(today.slice(5, 7)) - 1 : 0;
  return { year, month, yearView: one(sp.vue) === "annee" };
}
