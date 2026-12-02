/**
 * Dates et heures de l'horaire.
 * Une date de quart est une date « locale » du restaurant, écrite AAAA-MM-JJ.
 * En base, elle est stockée à minuit UTC (type DATE), sans fuseau.
 * Les heures sont des minutes depuis minuit; une fin après minuit dépasse 1440.
 */

const DAY_MS = 86_400_000;
export const EVENING_START = 16 * 60; // une disponibilité « soir » commence à 16 h

export const WEEKDAYS_FR = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const MONTHS_FR = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juill.", "août", "sept.", "oct.", "nov.", "déc."];

export function isDateStr(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
}

export function toDate(s: string): Date {
  if (!isDateStr(s)) throw new Error(`Date invalide : ${s}`);
  return new Date(`${s}T00:00:00Z`);
}

export function toDateStr(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function addDays(s: string, n: number): string {
  return toDateStr(new Date(toDate(s).getTime() + n * DAY_MS));
}

export function weekdayOf(s: string): number {
  return toDate(s).getUTCDay();
}

/** Premier jour de la semaine qui contient `s`. */
export function weekStart(s: string, weekStartsOn: number): string {
  const diff = (weekdayOf(s) - weekStartsOn + 7) % 7;
  return addDays(s, -diff);
}

export function weekDates(start: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

/** Aujourd'hui dans le fuseau du restaurant. */
export function todayIn(timezone: string, now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function formatDayLong(s: string): string {
  const d = toDate(s);
  return `${WEEKDAYS_FR[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS_FR[d.getUTCMonth()]}`;
}

export function formatDayShort(s: string): string {
  const d = toDate(s);
  return `${d.getUTCDate()} ${MONTHS_FR[d.getUTCMonth()]}`;
}

/** 960 → « 16 h », 990 → « 16 h 30 », 1530 → « 1 h 30 » (lendemain). */
export function formatMinute(m: number): string {
  const v = ((m % 1440) + 1440) % 1440;
  const h = Math.floor(v / 60);
  const min = v % 60;
  return min === 0 ? `${h} h` : `${h} h ${String(min).padStart(2, "0")}`;
}

/** Libellé d'un quart, ex. « 16 h – fermeture » ou « 10 h – env. 15 h ». */
export function formatShiftTime(start: number, end: number | null, opts: { endApprox?: boolean; hideEnd?: boolean } = {}): string {
  const s = formatMinute(start);
  if (opts.hideEnd) return `dès ${s}`;
  if (end == null) return `${s} – fermeture`;
  return `${s} – ${opts.endApprox ? "env. " : ""}${formatMinute(end)}`;
}

/** « 16:30 » → 990. Refuse une heure qui ne respecte pas le pas du restaurant. */
export function parseTime(input: string, stepMinutes = 5): number {
  const m = /^(\d{1,2})(?:[:h ]\s*(\d{2}))?$/i.exec(input.trim());
  if (!m) throw new TimeError("Heure invalide. Exemple : 16:30");
  const h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  if (h > 23 || min > 59) throw new TimeError("Heure invalide.");
  const total = h * 60 + min;
  if (total % stepMinutes !== 0) throw new TimeError(`Les heures avancent par ${stepMinutes} minutes dans ce restaurant.`);
  return total;
}

export class TimeError extends Error {}

/** Fin effective d'un quart, en minutes depuis le début de sa journée. */
export function effectiveEnd(start: number, end: number | null, closeMinute: number): number {
  let e = end ?? closeMinute;
  while (e <= start) e += 1440;
  return e;
}

export function shiftHours(start: number, end: number | null, closeMinute: number): number {
  return (effectiveEnd(start, end, closeMinute) - start) / 60;
}

/** Intervalle absolu (minutes depuis 1970) d'un quart, pour détecter les chevauchements. */
export function shiftInterval(date: string, start: number, end: number | null, closeMinute: number): [number, number] {
  const base = toDate(date).getTime() / 60_000;
  return [base + start, base + effectiveEnd(start, end, closeMinute)];
}

export function overlaps(a: [number, number], b: [number, number]): boolean {
  return a[0] < b[1] && b[0] < a[1];
}

export type DayAvailability = { day: boolean; evening: boolean };

/** Disponibilité pour un quart qui commence à `start` : exception de la date, sinon semaine type. */
export function availableFor(start: number, weekly: DayAvailability | undefined, exception: DayAvailability | undefined): boolean {
  const a = exception ?? weekly ?? { day: true, evening: true };
  return start < EVENING_START ? a.day : a.evening;
}

export function formatHours(h: number): string {
  if (!h) return "0 h";
  return `${(Math.round(h * 100) / 100).toString().replace(".", ",")} h`;
}

export function formatMoney(cents: number): string {
  return `${Math.round(cents / 100).toLocaleString("fr-CA")} $`;
}
