"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import {
  applyTemplateAction,
  assignShiftAction,
  copyWeekAction,
  createShiftAction,
  deleteShiftAction,
  deleteTemplateAction,
  publishWeekAction,
  saveTemplateAction,
  setDayNoteAction,
  updateShiftAction,
  type ActionResult,
} from "@/app/app/restaurants/[id]/horaire/actions";
import { SHIFT_TAGS } from "@/lib/constants";
import type { ManagerWeek } from "@/lib/schedule";
import { EVENING_START, formatDayShort, formatHours, formatMoney, formatShiftTime, WEEKDAYS_FR, weekdayOf } from "@/lib/time";

type Shift = ManagerWeek["shifts"][number];
type Employee = ManagerWeek["employees"][number];
type Editor = { mode: "new"; date: string; accessId: string | null } | { mode: "edit"; shiftId: string } | null;

function toHHMM(min: number): string {
  const v = ((min % 1440) + 1440) % 1440;
  return `${String(Math.floor(v / 60)).padStart(2, "0")}:${String(v % 60).padStart(2, "0")}`;
}
function fromHHMM(s: string): number {
  const [h, m] = s.split(":").map(Number);
  return h * 60 + (m || 0);
}

export function WeekGrid({ week }: { week: ManagerWeek }) {
  const rid = week.restaurant.id;
  const [pending, startTransition] = useTransition();
  const [flash, setFlash] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [editor, setEditor] = useState<Editor>(null);
  const [sectionFilter, setSectionFilter] = useState<string>("all");

  const positions = useMemo(() => {
    const m = new Map<string, { id: string; name: string; color: string; sectionId: string; sectionName: string; canManage: boolean }>();
    for (const s of week.sections) for (const p of s.positions) m.set(p.id, { ...p, sectionId: s.id, sectionName: s.name, canManage: s.canManage });
    return m;
  }, [week.sections]);
  const manageableSections = week.sections.filter((s) => s.canManage);

  const shifts = week.shifts.filter((s) => sectionFilter === "all" || s.sectionId === sectionFilter);
  const employees = week.employees.filter(
    (e) =>
      sectionFilter === "all" ||
      e.positionIds.some((pid) => positions.get(pid)?.sectionId === sectionFilter) ||
      shifts.some((s) => s.accessId === e.accessId),
  );
  const selectedShift = week.shifts.find((s) => s.id === selected) ?? null;
  const drafts = week.shifts.filter((s) => s.status === "DRAFT").length;
  const openCount = shifts.filter((s) => !s.accessId).length;

  const hoursByEmployee = new Map<string, number>();
  for (const s of week.shifts) if (s.accessId) hoursByEmployee.set(s.accessId, (hoursByEmployee.get(s.accessId) ?? 0) + s.hours);
  const rateOf = (accessId: string | null) => week.employees.find((e) => e.accessId === accessId)?.hourlyRateCents ?? null;
  const dayTotals = week.days.map((d) => shifts.filter((s) => s.date === d && s.accessId).reduce((a, s) => a + s.hours, 0));
  const dayCosts = week.days.map((d) =>
    shifts.filter((s) => s.date === d && s.accessId).reduce((a, s) => a + s.hours * (rateOf(s.accessId) ?? 0), 0),
  );
  const missingRates = shifts.some((s) => s.accessId && rateOf(s.accessId) == null);

  // Sur le téléphone, le panneau s'ouvre sous la liste : on le montre.
  const panelRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (editor && window.matchMedia("(max-width: 759px) and (orientation: portrait)").matches) panelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [editor]);

  function act(p: Promise<ActionResult>, after?: () => void) {
    startTransition(async () => {
      const r = await p;
      if (r.ok) {
        setFlash(r.message ? { kind: "ok", text: r.message } : null);
        after?.();
      } else setFlash({ kind: "error", text: r.error });
    });
  }

  function assign(shiftId: string, accessId: string | null) {
    act(assignShiftAction(rid, shiftId, accessId));
  }

  function moveShift(shiftId: string, date: string, accessId: string | null) {
    act(updateShiftAction(rid, shiftId, { date, accessId }));
  }

  return (
    <div className="stack">
      <div className="row">
        <Link className="btn secondary small" href={`?semaine=${week.prevWeek}`} aria-label="Semaine précédente">←</Link>
        <strong style={{ fontSize: "1.1rem" }}>Semaine du {formatDayShort(week.start)} au {formatDayShort(week.days[6])}</strong>
        <Link className="btn secondary small" href={`?semaine=${week.nextWeek}`} aria-label="Semaine suivante">→</Link>
        <span className={`chip ${drafts ? "chip-draft" : "chip-ok"}`}>{drafts ? `${drafts} quart(s) en brouillon` : "Tout est publié"}</span>
        <span className="spacer" />
        <button className="btn" disabled={pending || drafts === 0} onClick={() => act(publishWeekAction(rid, week.start))}>
          Publier
        </button>
      </div>

      <div className="row" role="group" aria-label="Filtrer par section">
        <button className={`pill ${sectionFilter === "all" ? "on" : ""}`} onClick={() => setSectionFilter("all")}>Tout</button>
        {week.sections.filter((s) => s.canManage).map((s) => (
          <button key={s.id} className={`pill ${sectionFilter === s.id ? "on" : ""}`} onClick={() => setSectionFilter(s.id)}>
            <span className="dot" style={{ background: s.color }} /> {s.name}
          </button>
        ))}
        <span className="spacer" />
        <WeekTools week={week} pending={pending} act={act} />
      </div>

      {flash && <p role={flash.kind === "error" ? "alert" : "status"} className={`flash ${flash.kind}`}>{flash.text}</p>}

      {!editor && <p className="hint only-desktop" style={{ margin: "0 0 8px" }}>Cliquez sur un quart pour le modifier, ou sur « + » dans une case pour en ajouter un.</p>}
      <div className="grid-layout">
        <DayList
          week={week}
          shifts={shifts}
          positions={positions}
          selected={selected}
          dayCosts={dayCosts}
          dayTotals={dayTotals}
          onSelect={(id) => { setSelected(id); setEditor({ mode: "edit", shiftId: id }); }}
          onAdd={(date) => { setSelected(null); setEditor({ mode: "new", date, accessId: null }); }}
          onSaveNote={(d, text) => act(setDayNoteAction(rid, d, text))}
        />
        <div className="grid-scroll only-desktop" aria-busy={pending}>
          <div className="wg" style={{ gridTemplateColumns: "170px repeat(7, minmax(120px, 1fr)) 70px" }}>
            <div className="wg-head">Employé</div>
            {week.days.map((d) => (
              <div key={d} className={`wg-head ${d === week.today ? "is-today" : ""} ${[0, 6].includes(weekdayOf(d)) ? "is-weekend" : ""}`}>
                <div className="cap">{WEEKDAYS_FR[weekdayOf(d)]}</div>
                <div className="hint">{formatDayShort(d)}</div>
              </div>
            ))}
            <div className="wg-head">Total</div>

            <div className="wg-label wg-note-label">Notes du jour</div>
            {week.days.map((d) => (
              <DayNote key={d} value={week.notes[d] ?? ""} onSave={(text) => act(setDayNoteAction(rid, d, text))} />
            ))}
            <div className="wg-note-cell" />

            <Row
              label="Quarts à combler"
              sub={`${openCount} sans employé`}
              accessId={null}
              week={week}
              shifts={shifts}
              employee={null}
              positions={positions}
              selected={selected}
              onSelect={(id) => { setSelected(id); setEditor({ mode: "edit", shiftId: id }); }}
              onAdd={(date) => { setSelected(null); setEditor({ mode: "new", date, accessId: null }); }}
              onDropEmployee={assign}
              onDropShift={moveShift}
              total=""
              open
            />
            {employees.map((e) => (
              <Row
                key={e.accessId}
                label={e.name}
                sub={e.positionIds.map((p) => positions.get(p)?.name).filter(Boolean).join(", ")}
                accessId={e.accessId}
                week={week}
                shifts={shifts}
                employee={e}
                positions={positions}
                selected={selected}
                onSelect={(id) => { setSelected(id); setEditor({ mode: "edit", shiftId: id }); }}
                onAdd={(date) => { setSelected(null); setEditor({ mode: "new", date, accessId: e.accessId }); }}
                onDropEmployee={assign}
                onDropShift={moveShift}
                total={formatHours(hoursByEmployee.get(e.accessId) ?? 0)}
              />
            ))}

            <div className="wg-label wg-total">Heures</div>
            {dayTotals.map((t, i) => <div key={i} className="wg-total">{formatHours(t)}</div>)}
            <div className="wg-total"><strong>{formatHours(dayTotals.reduce((a, b) => a + b, 0))}</strong></div>

            <div className="wg-label wg-cost">Coût de main-d'œuvre</div>
            {dayCosts.map((c, i) => <div key={i} className="wg-cost">{formatMoney(c)}</div>)}
            <div className="wg-cost"><strong>{formatMoney(dayCosts.reduce((a, b) => a + b, 0))}</strong></div>
          </div>
          {missingRates && <p className="hint">Certains employés n'ont pas de taux horaire : leur coût n'est pas compté. Ajoutez-le dans l'onglet Équipe.</p>}
          {employees.length === 0 && <p className="hint">Aucun employé encore. Invitez votre équipe dans l'onglet Équipe.</p>}
        </div>

        {editor && (
        <aside className="card stack grid-panel" ref={panelRef}>
            <ShiftEditor
              key={editor.mode === "edit" ? editor.shiftId : `${editor.date}-${editor.accessId}`}
              week={week}
              editor={editor}
              shift={editor.mode === "edit" ? week.shifts.find((s) => s.id === editor.shiftId) ?? null : null}
              manageableSections={manageableSections}
              pending={pending}
              onCancel={() => { setEditor(null); setSelected(null); }}
              act={act}
            />
          {selectedShift && (
            <EmployeePicker
              week={week}
              shift={selectedShift}
              positions={positions}
              hoursByEmployee={hoursByEmployee}
              pending={pending}
              onAssign={(accessId) => assign(selectedShift.id, accessId)}
            />
          )}
        </aside>
        )}
      </div>
    </div>
  );
}

/** Vue du gérant sur le téléphone : un jour à la fois, quarts regroupés par section. */
function DayList(props: {
  week: ManagerWeek;
  shifts: Shift[];
  positions: Map<string, { name: string; color: string; sectionId: string; sectionName: string }>;
  selected: string | null;
  dayTotals: number[];
  dayCosts: number[];
  onSelect: (id: string) => void;
  onAdd: (date: string) => void;
  onSaveNote: (date: string, text: string) => void;
}) {
  const { week } = props;
  const initial = week.days.includes(week.today) ? week.today : week.days[0];
  const [day, setDay] = useState(initial);
  const i = week.days.indexOf(day);
  const list = props.shifts.filter((s) => s.date === day).sort((a, b) => a.startMinute - b.startMinute);
  const name = (accessId: string | null) => week.employees.find((e) => e.accessId === accessId)?.name;
  const absent = week.employees.filter((e) => e.leaves[i]).map((e) => `${e.name} (${e.leaves[i]!.toLowerCase()})`);
  const unavailable = week.employees
    .filter((e) => !e.leaves[i] && e.availability[i] && !e.availability[i].day && !e.availability[i].evening)
    .map((e) => e.name);
  const sections = week.sections.filter((s) => list.some((sh) => sh.sectionId === s.id));

  return (
    <div className="day-list only-phone">
      <div className="day-tabs" role="tablist" aria-label="Jour">
        {week.days.map((d, j) => {
          const count = props.shifts.filter((s) => s.date === d).length;
          return (
            <button key={d} type="button" role="tab" aria-selected={d === day} className={`day-tab ${d === day ? "on" : ""} ${d === week.today ? "is-today" : ""}`} onClick={() => setDay(d)}>
              <span className="cap">{WEEKDAYS_FR[weekdayOf(d)].slice(0, 3)}</span>
              <strong>{Number(d.slice(8))}</strong>
              <span className="day-tab-count">{count || "·"}</span>
              <span className="sr-only">{count} quarts, {formatHours(props.dayTotals[j])}</span>
            </button>
          );
        })}
      </div>

      <div className="day-summary">
        <span><strong>{formatHours(props.dayTotals[i])}</strong> prévues</span>
        <span><strong>{formatMoney(props.dayCosts[i])}</strong> de main-d'œuvre</span>
      </div>

      <DayNoteMobile key={day} value={week.notes[day] ?? ""} onSave={(t) => props.onSaveNote(day, t)} />

      {(absent.length > 0 || unavailable.length > 0) && (
        <p className="hint" style={{ margin: 0 }}>
          {absent.length > 0 && <>Absents : {absent.join(", ")}. </>}
          {unavailable.length > 0 && <>Non disponibles : {unavailable.join(", ")}.</>}
        </p>
      )}

      {list.length === 0 && <p className="muted">Aucun quart ce jour-là.</p>}
      {sections.map((sec) => (
        <section key={sec.id} className="stack" style={{ gap: 6 }}>
          <h3 className="section-title" style={{ ["--sec" as string]: sec.color }}>{sec.name}</h3>
          {list.filter((s) => s.sectionId === sec.id).map((s) => {
            const p = props.positions.get(s.positionId);
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => props.onSelect(s.id)}
                className={`mshift ${s.accessId ? "" : "is-open"} ${s.status === "DRAFT" ? "is-draft" : ""} ${props.selected === s.id ? "is-selected" : ""}`}
                style={{ ["--pos" as string]: p?.color ?? "#5b6b7a" }}
              >
                <span className="mshift-time">{formatShiftTime(s.startMinute, s.endMinute, { endApprox: s.endApprox })}</span>
                <span className="mshift-who">{s.accessId ? name(s.accessId) : "À combler"}</span>
                <span className="mshift-pos">{p?.name}{s.tags.length ? ` · ${s.tags.join(", ")}` : ""}{s.status === "DRAFT" ? " · brouillon" : ""}</span>
              </button>
            );
          })}
        </section>
      ))}
      <button type="button" className="btn secondary" onClick={() => props.onAdd(day)}>+ Ajouter un quart</button>
      <p className="hint" style={{ textAlign: "center", margin: 0 }}>Tournez le téléphone pour voir la semaine complète.</p>
    </div>
  );
}

function DayNoteMobile({ value, onSave }: { value: string; onSave: (text: string) => void }) {
  const [text, setText] = useState(value);
  return (
    <label className="day-note-mobile">
      <span className="sr-only">Note du jour</span>
      <input type="text" value={text} placeholder="Note du jour (ex. groupe de 40 à 19 h)" maxLength={120}
        onChange={(e) => setText(e.target.value)} onBlur={() => { if (text !== value) onSave(text); }} />
    </label>
  );
}

function Row(props: {
  label: string;
  sub: string;
  accessId: string | null;
  week: ManagerWeek;
  shifts: Shift[];
  employee: Employee | null;
  positions: Map<string, { name: string; color: string }>;
  selected: string | null;
  onSelect: (id: string) => void;
  onAdd: (date: string) => void;
  onDropEmployee: (shiftId: string, accessId: string) => void;
  onDropShift: (shiftId: string, date: string, accessId: string | null) => void;
  total: string;
  open?: boolean;
}) {
  const { week, employee } = props;
  return (
    <>
      <div className={`wg-label ${props.open ? "wg-open" : ""}`}>
        <strong>{props.label}</strong>
        <span className="hint">{props.sub}</span>
      </div>
      {week.days.map((d, i) => {
        const list = props.shifts.filter((s) => s.date === d && s.accessId === props.accessId);
        const leave = employee?.leaves[i];
        const av = employee?.availability[i];
        const elsewhere = employee?.elsewhere.filter((x) => x.date === d) ?? [];
        return (
          <div
            key={d}
            className={`wg-cell ${props.open ? "wg-open" : ""}`}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              const shiftId = e.dataTransfer.getData("text/shift");
              if (shiftId) props.onDropShift(shiftId, d, props.accessId);
            }}
          >
            {leave && <div className="wg-leave">{leave}</div>}
            {av && !leave && (!av.day || !av.evening) && (
              <div className="wg-avail" title={av.note ?? undefined}>
                {!av.day && !av.evening ? "Non dispo" : !av.day ? "Dispo le soir" : "Dispo le jour"}
              </div>
            )}
            {elsewhere.map((x, j) => <div key={j} className="wg-elsewhere">{x.label}</div>)}
            {list.map((s) => {
              const p = props.positions.get(s.positionId);
              return (
                <button
                  key={s.id}
                  type="button"
                  draggable
                  onDragStart={(e) => e.dataTransfer.setData("text/shift", s.id)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    const accessId = e.dataTransfer.getData("text/employee");
                    if (accessId) {
                      e.stopPropagation();
                      props.onDropEmployee(s.id, accessId);
                    }
                  }}
                  onClick={() => props.onSelect(s.id)}
                  className={`wg-shift ${s.accessId ? "" : "is-open"} ${s.status === "DRAFT" ? "is-draft" : ""} ${props.selected === s.id ? "is-selected" : ""}`}
                  style={{ ["--pos" as string]: p?.color ?? "#5b6b7a" }}
                  aria-label={`${p?.name}, ${formatShiftTime(s.startMinute, s.endMinute, { endApprox: s.endApprox })}${s.status === "DRAFT" ? ", brouillon" : ""}`}
                >
                  <span className="wg-time">{formatShiftTime(s.startMinute, s.endMinute, { endApprox: s.endApprox })}</span>
                  <span className="wg-pos">{p?.name}{s.tags.length ? ` · ${s.tags.join(", ")}` : ""}</span>
                  {s.note && <span className="wg-pos">{s.note}</span>}
                </button>
              );
            })}
            <button type="button" className="wg-add" onClick={() => props.onAdd(d)} aria-label={`Ajouter un quart ${WEEKDAYS_FR[weekdayOf(d)]}${employee ? ` pour ${employee.name}` : ""}`}>+</button>
          </div>
        );
      })}
      <div className={`wg-cell wg-sum ${props.open ? "wg-open" : ""}`}>{props.total}</div>
    </>
  );
}

function DayNote({ value, onSave }: { value: string; onSave: (text: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(value);
  if (!editing) {
    return (
      <button type="button" className="wg-note-cell wg-note-btn" onClick={() => { setText(value); setEditing(true); }}>
        {value || <span className="hint">+ note</span>}
      </button>
    );
  }
  return (
    <form
      className="wg-note-cell"
      onSubmit={(e) => { e.preventDefault(); onSave(text); setEditing(false); }}
    >
      <input type="text" value={text} onChange={(e) => setText(e.target.value)} maxLength={120} autoFocus aria-label="Note du jour"
        onBlur={() => { if (text !== value) onSave(text); setEditing(false); }} style={{ width: "100%", minHeight: 36, padding: "4px 6px" }} />
    </form>
  );
}

function ShiftEditor(props: {
  week: ManagerWeek;
  editor: NonNullable<Editor>;
  shift: Shift | null;
  manageableSections: ManagerWeek["sections"];
  pending: boolean;
  onCancel: () => void;
  act: (p: Promise<ActionResult>, after?: () => void) => void;
}) {
  const { week, shift } = props;
  const step = week.restaurant.timeStepMinutes;
  const firstPosition = props.manageableSections[0]?.positions[0]?.id ?? "";
  const [date, setDate] = useState(shift?.date ?? (props.editor.mode === "new" ? props.editor.date : week.start));
  const [positionId, setPositionId] = useState(shift?.positionId ?? firstPosition);
  const [start, setStart] = useState(toHHMM(shift?.startMinute ?? 16 * 60));
  const [untilClose, setUntilClose] = useState(shift ? shift.endMinute == null : true);
  const [end, setEnd] = useState(toHHMM(shift?.endMinute ?? 22 * 60));
  const [approx, setApprox] = useState(shift?.endApprox ?? false);
  const [note, setNote] = useState(shift?.note ?? "");
  const [tags, setTags] = useState<string[]>(shift?.tags ?? []);
  const [accessId, setAccessId] = useState<string>(shift?.accessId ?? (props.editor.mode === "new" ? props.editor.accessId ?? "" : ""));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const s = fromHHMM(start);
    let en: number | null = null;
    if (!untilClose) {
      en = fromHHMM(end);
      if (en <= s) en += 1440; // fin après minuit
    }
    const input = { date, positionId, startMinute: s, endMinute: en, endApprox: approx, note, tags, accessId: accessId || null };
    if (shift) props.act(updateShiftAction(week.restaurant.id, shift.id, input));
    else props.act(createShiftAction(week.restaurant.id, input), props.onCancel);
  }

  return (
    <form className="stack" onSubmit={submit}>
      <div className="row">
        <h2 style={{ margin: 0 }}>{shift ? "Modifier le quart" : "Nouveau quart"}</h2>
        {shift?.status === "DRAFT" && <span className="chip chip-draft">Brouillon</span>}
        <span className="spacer" />
        <button type="button" className="btn secondary small" onClick={props.onCancel}>Fermer</button>
      </div>
      <label>Jour
        <select value={date} onChange={(e) => setDate(e.target.value)}>
          {week.days.map((d) => <option key={d} value={d}>{WEEKDAYS_FR[weekdayOf(d)]} {formatDayShort(d)}</option>)}
        </select>
      </label>
      <label>Poste
        <select value={positionId} onChange={(e) => setPositionId(e.target.value)}>
          {props.manageableSections.map((s) => (
            <optgroup key={s.id} label={s.name}>
              {s.positions.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </optgroup>
          ))}
        </select>
      </label>
      <div className="row" style={{ alignItems: "flex-end" }}>
        <label>Début<input type="time" value={start} step={step * 60} onChange={(e) => setStart(e.target.value)} required /></label>
        <label>Fin
          <select value={untilClose ? "close" : "time"} onChange={(e) => setUntilClose(e.target.value === "close")}>
            <option value="close">Fermeture</option>
            <option value="time">Heure précise</option>
          </select>
        </label>
        {!untilClose && <label>Heure de fin<input type="time" value={end} step={step * 60} onChange={(e) => setEnd(e.target.value)} required /></label>}
      </div>
      {!untilClose && (
        <label className="inline"><input type="checkbox" checked={approx} onChange={(e) => setApprox(e.target.checked)} /> Fin approximative</label>
      )}
      <p className="hint" style={{ margin: 0 }}>Les heures avancent par {step === 60 ? "heure" : `${step} minutes`}.</p>
      <fieldset>
        <legend>Étiquettes</legend>
        <div className="row">
          {SHIFT_TAGS.map((t) => (
            <label key={t} className="inline">
              <input type="checkbox" checked={tags.includes(t)} onChange={(e) => setTags(e.target.checked ? [...tags, t] : tags.filter((x) => x !== t))} /> {t}
            </label>
          ))}
        </div>
      </fieldset>
      <label>Note<input type="text" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="ex. Groupe 40 pers." /></label>
      <label>Employé
        <select value={accessId} onChange={(e) => setAccessId(e.target.value)}>
          <option value="">À combler</option>
          {week.employees.map((e) => <option key={e.accessId} value={e.accessId}>{e.name}</option>)}
        </select>
      </label>
      <div className="row">
        <button className="btn" type="submit" disabled={props.pending}>{shift ? "Enregistrer" : "Ajouter le quart"}</button>
        {shift && (
          <button type="button" className="btn danger" disabled={props.pending}
            onClick={() => props.act(deleteShiftAction(week.restaurant.id, shift.id), props.onCancel)}>Supprimer</button>
        )}
      </div>
    </form>
  );
}

function EmployeePicker(props: {
  week: ManagerWeek;
  shift: Shift;
  positions: Map<string, { name: string; color: string }>;
  hoursByEmployee: Map<string, number>;
  pending: boolean;
  onAssign: (accessId: string | null) => void;
}) {
  const { week, shift } = props;
  const dayIndex = week.days.indexOf(shift.date);
  const evening = shift.startMinute >= EVENING_START;
  const rows = week.employees
    .map((e) => {
      const av = e.availability[dayIndex];
      const available = av ? (evening ? av.evening : av.day) : true;
      const leave = e.leaves[dayIndex];
      const hasPosition = e.positionIds.includes(shift.positionId);
      const busy = week.shifts.some((s) => s.id !== shift.id && s.accessId === e.accessId && s.date === shift.date) || e.elsewhere.some((x) => x.date === shift.date);
      const score = (hasPosition ? 0 : 4) + (leave ? 3 : 0) + (available ? 0 : 2) + (busy ? 1 : 0);
      return { e, available, leave, hasPosition, busy, score };
    })
    .sort((a, b) => a.score - b.score || a.e.name.localeCompare(b.e.name));

  return (
    <div className="stack" style={{ gap: 8 }}>
      <h2 style={{ margin: "8px 0 0" }}>Placer un employé</h2>
      <p className="hint" style={{ margin: 0 }}>Cliquez un nom, ou glissez-le sur un quart de la grille.</p>
      {shift.accessId && (
        <button className="btn secondary small" disabled={props.pending} onClick={() => props.onAssign(null)}>Remettre à combler</button>
      )}
      <ul className="picker">
        {rows.map(({ e, available, leave, hasPosition, busy }) => {
          const status = leave ? "En congé" : !available ? "Non disponible" : busy ? "Déjà un quart ce jour" : "Disponible";
          const tone = leave ? "leave" : !available ? "no" : busy ? "busy" : "yes";
          return (
            <li key={e.accessId}>
              <button
                type="button"
                draggable
                onDragStart={(ev) => ev.dataTransfer.setData("text/employee", e.accessId)}
                className={`picker-btn ${!hasPosition || tone !== "yes" ? "dim" : ""} ${shift.accessId === e.accessId ? "current" : ""}`}
                disabled={props.pending || shift.accessId === e.accessId}
                onClick={() => props.onAssign(e.accessId)}
              >
                <span className={`av av-${tone}`} aria-hidden="true" />
                <span className="stack" style={{ gap: 0, flex: 1, textAlign: "left" }}>
                  <strong>{e.name}</strong>
                  <span className="hint">{status}{hasPosition ? "" : " · autre poste"}</span>
                </span>
                <span className="hint">{formatHours(props.hoursByEmployee.get(e.accessId) ?? 0)}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function WeekTools({ week, pending, act }: { week: ManagerWeek; pending: boolean; act: (p: Promise<ActionResult>) => void }) {
  const [open, setOpen] = useState(false);
  const [withEmployees, setWithEmployees] = useState(true);
  const [templateId, setTemplateId] = useState(week.templates[0]?.id ?? "");
  const [name, setName] = useState("");
  const rid = week.restaurant.id;
  return (
    <div style={{ position: "relative" }}>
      <button className="btn secondary small" onClick={() => setOpen(!open)} aria-expanded={open}>Gabarits et copie</button>
      {open && (
        <div className="card stack tools-pop">
          <label className="inline"><input type="checkbox" checked={withEmployees} onChange={(e) => setWithEmployees(e.target.checked)} /> Garder les employés placés</label>
          <button className="btn secondary small" disabled={pending} onClick={() => act(copyWeekAction(rid, week.prevWeek, week.start, withEmployees))}>
            Copier la semaine passée ici
          </button>
          {week.templates.length > 0 && (
            <div className="row" style={{ alignItems: "flex-end" }}>
              <label style={{ flex: 1 }}>Gabarit
                <select value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
                  {week.templates.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.count} quarts)</option>)}
                </select>
              </label>
              <button className="btn secondary small" disabled={pending || !templateId} onClick={() => act(applyTemplateAction(rid, templateId, week.start, withEmployees))}>Appliquer</button>
              <button className="btn danger small" disabled={pending || !templateId} onClick={() => act(deleteTemplateAction(rid, templateId))}>Supprimer</button>
            </div>
          )}
          <form className="row" style={{ alignItems: "flex-end" }} onSubmit={(e) => { e.preventDefault(); act(saveTemplateAction(rid, week.start, name)); setName(""); }}>
            <label style={{ flex: 1 }}>Enregistrer cette semaine comme gabarit
              <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Semaine normale" required />
            </label>
            <button className="btn secondary small" type="submit" disabled={pending}>Enregistrer</button>
          </form>
        </div>
      )}
    </div>
  );
}
