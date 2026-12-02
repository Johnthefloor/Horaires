import { db } from "./db";
import { ForbiddenError, isOwner, type RestaurantContext } from "./permissions";
import { toDateStr } from "./time";

/**
 * Copie complète d'un restaurant, pour le propriétaire : réglages, sections, postes, équipe
 * (actifs et retirés), horaires, gabarits, disponibilités, demandes et journal.
 * Aucun mot de passe, jeton ou session n'y figure.
 */
export async function exportRestaurant(ctx: RestaurantContext) {
  if (!isOwner(ctx)) throw new ForbiddenError("Seul le propriétaire télécharge une copie.");
  const r = await db.restaurant.findUniqueOrThrow({
    where: { id: ctx.restaurantId },
    include: {
      sections: { orderBy: { sortOrder: "asc" } },
      positions: { orderBy: [{ sectionId: "asc" }, { sortOrder: "asc" }] },
      access: {
        include: {
          membership: { include: { user: { include: { weeklyAvailability: true, availabilityExceptions: true } } } },
          positions: true,
          managedSections: true,
        },
      },
      shifts: { orderBy: [{ date: "asc" }, { startMinute: "asc" }] },
      dayNotes: { orderBy: { date: "asc" } },
      templates: { include: { shifts: true } },
      requests: { orderBy: { createdAt: "asc" } },
      invitations: { where: { acceptedAt: null }, orderBy: { createdAt: "asc" } },
    },
  });
  const journal = await db.auditLog.findMany({ where: { restaurantId: r.id }, orderBy: { createdAt: "asc" } });
  return {
    format: "brigade-copie",
    version: 1,
    exportedAt: new Date().toISOString(),
    restaurant: {
      id: r.id,
      name: r.name,
      timezone: r.timezone,
      timeStepMinutes: r.timeStepMinutes,
      showEndTime: r.showEndTime,
      employeeVisibility: r.employeeVisibility,
      replacementApproval: r.replacementApproval,
      weekStartsOn: r.weekStartsOn,
      closeMinute: r.closeMinute,
    },
    sections: r.sections.map((s) => ({ id: s.id, name: s.name, color: s.color, sortOrder: s.sortOrder })),
    positions: r.positions.map((p) => ({ id: p.id, sectionId: p.sectionId, name: p.name, color: p.color, sortOrder: p.sortOrder, archived: p.archived })),
    team: r.access.map((a) => {
      const u = a.membership.user;
      return {
        accessId: a.id,
        name: u.name,
        email: u.email,
        phone: u.phone,
        role: a.role,
        active: a.active,
        hourlyRateCents: a.hourlyRateCents,
        positionIds: a.positions.map((p) => p.positionId),
        managedSectionIds: a.managedSections.map((m) => m.sectionId),
        since: a.createdAt.toISOString(),
        weeklyAvailability: u.weeklyAvailability.map((w) => ({ weekday: w.weekday, day: w.day, evening: w.evening })),
        availabilityExceptions: u.availabilityExceptions.map((e) => ({ date: toDateStr(e.date), day: e.day, evening: e.evening, note: e.note })),
      };
    }),
    pendingInvitations: r.invitations.map((i) => ({
      name: i.name, email: i.email, phone: i.phone, role: i.role, sectionIds: i.sectionIds, positionIds: i.positionIds, hourlyRateCents: i.hourlyRateCents, expiresAt: i.expiresAt.toISOString(),
    })),
    shifts: r.shifts.map((s) => ({
      id: s.id, date: toDateStr(s.date), positionId: s.positionId, accessId: s.accessId, startMinute: s.startMinute, endMinute: s.endMinute,
      endApprox: s.endApprox, note: s.note, tags: s.tags, status: s.status,
    })),
    dayNotes: r.dayNotes.map((d) => ({ date: toDateStr(d.date), text: d.text })),
    templates: r.templates.map((t) => ({
      name: t.name,
      shifts: t.shifts.map((s) => ({ dayOffset: s.dayOffset, positionId: s.positionId, accessId: s.accessId, startMinute: s.startMinute, endMinute: s.endMinute, endApprox: s.endApprox, note: s.note, tags: s.tags })),
    })),
    requests: r.requests.map((q) => ({
      id: q.id, type: q.type, status: q.status, requesterAccessId: q.requesterAccessId, takerAccessId: q.takerAccessId, shiftId: q.shiftId,
      targetShiftId: q.targetShiftId, startDate: q.startDate ? toDateStr(q.startDate) : null, endDate: q.endDate ? toDateStr(q.endDate) : null,
      reason: q.reason, createdAt: q.createdAt.toISOString(),
    })),
    journal: journal.map((j) => ({ at: j.createdAt.toISOString(), by: j.actorName, action: j.action, summary: j.summary, details: j.details })),
  };
}

function csvCell(v: unknown): string {
  const s = v == null ? "" : String(v);
  // Les tableurs exécutent une cellule qui commence par = + - @ : on la neutralise.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n;]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function toCsv(rows: unknown[][]): string {
  // BOM pour qu'Excel lise les accents.
  return "﻿" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

const ROLE = { MANAGER: "Gérant", SECTION_LEAD: "Responsable de section", EMPLOYEE: "Employé" } as const;

export function teamCsv(data: Awaited<ReturnType<typeof exportRestaurant>>): string {
  const pos = new Map(data.positions.map((p) => [p.id, p.name]));
  return toCsv([
    ["Nom", "Courriel", "Cellulaire", "Rôle", "Postes", "Taux horaire", "Statut", "Depuis"],
    ...data.team.map((m) => [
      m.name, m.email, m.phone, ROLE[m.role], m.positionIds.map((id) => pos.get(id)).join(" / "),
      m.hourlyRateCents == null ? "" : (m.hourlyRateCents / 100).toFixed(2), m.active ? "Actif" : "Retiré", m.since.slice(0, 10),
    ]),
  ]);
}

export function journalCsv(data: Awaited<ReturnType<typeof exportRestaurant>>): string {
  return toCsv([["Date", "Par", "Action"], ...data.journal.map((j) => [j.at.replace("T", " ").slice(0, 16), j.by, j.summary])]);
}
