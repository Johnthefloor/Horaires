import { db } from "./db";
import { ForbiddenError, isScheduler, type RestaurantContext } from "./permissions";
import { addDays, formatShiftTime, shiftHours, toDate, toDateStr } from "./time";

export type CalendarDay = {
  /** Intensité de 0 à 3 pour la couleur de la case. */
  level: number;
  /** Texte court affiché au survol et lu par les lecteurs d'écran. */
  label: string;
  /** Marque spéciale : congé, malade ou note du jour. */
  mark?: "leave" | "pending" | "note";
  href?: string;
};

export type YearCalendar = { year: number; days: Record<string, CalendarDay>; monthHours: number[] };

function yearRange(year: number) {
  return { from: toDate(`${year}-01-01`), to: toDate(`${year}-12-31`) };
}

function eachDate(from: string, to: string, fn: (d: string) => void) {
  for (let d = from; d <= to; d = addDays(d, 1)) fn(d);
}

/** L'année d'un employé : ses quarts publiés, ses congés (acceptés ou demandés) et ses absences. */
export async function myYear(userId: string, year: number): Promise<YearCalendar> {
  const { from, to } = yearRange(year);
  const [shifts, leaves] = await Promise.all([
    db.shift.findMany({
      where: { status: "PUBLISHED", access: { membership: { userId }, active: true }, date: { gte: from, lte: to } },
      include: { position: true, restaurant: true },
      orderBy: [{ date: "asc" }, { startMinute: "asc" }],
    }),
    db.request.findMany({
      where: {
        requester: { membership: { userId } },
        type: { in: ["TIME_OFF", "SICK"] },
        status: { in: ["APPROVED", "PENDING", "OPEN"] },
        OR: [{ startDate: { lte: to }, endDate: { gte: from } }, { shift: { date: { gte: from, lte: to } } }],
      },
      include: { shift: true },
    }),
  ]);
  const days: Record<string, CalendarDay> = {};
  const monthHours = Array(12).fill(0);
  for (const s of shifts) {
    const d = toDateStr(s.date);
    const h = shiftHours(s.startMinute, s.endMinute, s.restaurant.closeMinute);
    monthHours[s.date.getUTCMonth()] += h;
    const text = `${formatShiftTime(s.startMinute, s.endMinute, { endApprox: s.endApprox, hideEnd: !s.restaurant.showEndTime })} ${s.position.name}`;
    const prev = days[d];
    days[d] = {
      level: Math.min(3, (prev?.level ?? 0) + (h >= 6 ? 2 : 1)),
      label: prev ? `${prev.label}; ${text}` : text,
      href: `/app/semaine/${s.restaurantId}?semaine=${d}`,
    };
  }
  for (const r of leaves) {
    const label = r.type === "SICK" ? "Malade" : r.status === "APPROVED" ? "Congé" : "Congé demandé";
    const mark = r.type === "TIME_OFF" && r.status !== "APPROVED" ? "pending" : "leave";
    const start = r.startDate ? toDateStr(r.startDate) : r.shift ? toDateStr(r.shift.date) : null;
    const end = r.endDate ? toDateStr(r.endDate) : start;
    if (!start || !end) continue;
    eachDate(start, end, (d) => {
      if (d < `${year}-01-01` || d > `${year}-12-31`) return;
      days[d] = { level: days[d]?.level ?? 0, label: days[d] ? `${label}; ${days[d].label}` : label, mark, href: days[d]?.href };
    });
  }
  return { year, days, monthHours: monthHours.map((h) => Math.round(h * 10) / 10) };
}

/** L'année d'un restaurant pour le gérant : heures prévues par jour, congés et notes. */
export async function restaurantYear(ctx: RestaurantContext, year: number): Promise<YearCalendar> {
  if (!isScheduler(ctx)) throw new ForbiddenError("Réservé aux gérants.");
  const { from, to } = yearRange(year);
  const restaurant = await db.restaurant.findUniqueOrThrow({ where: { id: ctx.restaurantId } });
  const [shifts, leaves, notes] = await Promise.all([
    db.shift.findMany({ where: { restaurantId: ctx.restaurantId, date: { gte: from, lte: to } } }),
    db.request.findMany({
      where: { restaurantId: ctx.restaurantId, type: "TIME_OFF", status: "APPROVED", startDate: { lte: to }, endDate: { gte: from } },
    }),
    db.dayNote.findMany({ where: { restaurantId: ctx.restaurantId, date: { gte: from, lte: to } } }),
  ]);
  const agg = new Map<string, { hours: number; count: number; open: number; drafts: number }>();
  const monthHours = Array(12).fill(0);
  for (const s of shifts) {
    const d = toDateStr(s.date);
    const h = shiftHours(s.startMinute, s.endMinute, restaurant.closeMinute);
    const a = agg.get(d) ?? { hours: 0, count: 0, open: 0, drafts: 0 };
    a.hours += h;
    a.count += 1;
    if (!s.accessId) a.open += 1;
    if (s.status === "DRAFT") a.drafts += 1;
    agg.set(d, a);
    monthHours[s.date.getUTCMonth()] += h;
  }
  const leaveCount = new Map<string, number>();
  for (const r of leaves) {
    eachDate(toDateStr(r.startDate!), toDateStr(r.endDate!), (d) => leaveCount.set(d, (leaveCount.get(d) ?? 0) + 1));
  }
  const max = Math.max(1, ...[...agg.values()].map((a) => a.hours));
  const days: Record<string, CalendarDay> = {};
  const href = (d: string) => `/app/restaurants/${ctx.restaurantId}/horaire?semaine=${d}`;
  for (const [d, a] of agg) {
    const parts = [`${a.count} quart${a.count > 1 ? "s" : ""}, ${Math.round(a.hours * 10) / 10} h`];
    if (a.open) parts.push(`${a.open} à combler`);
    if (a.drafts) parts.push(`${a.drafts} non publié${a.drafts > 1 ? "s" : ""}`);
    days[d] = { level: Math.max(1, Math.ceil((a.hours / max) * 3)), label: parts.join(", "), href: href(d) };
  }
  for (const [d, n] of leaveCount) {
    if (d < `${year}-01-01` || d > `${year}-12-31`) continue;
    const text = `${n} en congé`;
    days[d] = { level: days[d]?.level ?? 0, label: days[d] ? `${days[d].label}, ${text}` : text, mark: "leave", href: href(d) };
  }
  for (const n of notes) {
    const d = toDateStr(n.date);
    days[d] = { level: days[d]?.level ?? 0, label: days[d] ? `${days[d].label}. Note : ${n.text}` : `Note : ${n.text}`, mark: days[d]?.mark ?? "note", href: href(d) };
  }
  return { year, days, monthHours: monthHours.map((h) => Math.round(h * 10) / 10) };
}
