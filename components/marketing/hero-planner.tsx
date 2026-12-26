"use client";

import { useRef, useState } from "react";
import { clsx } from "clsx";

/**
 * A working miniature of the app's Kalender week grid (same blocks, colours
 * and labels), with example data and local state only. Pointer events rather
 * than HTML5 drag, so it also works on touch; arrow keys move a focused shift.
 */
const DAYS = ["MAN", "TIR", "ONS", "TOR", "FRE"];
const DAY_NAMES = ["mandag", "tirsdag", "onsdag", "torsdag", "fredag"];
const CREW = ["Emil", "Sofie", "Rune", "Freja"];
const PROJECTS = {
  engvej: { name: "Engvej", short: "Eng", color: "#003594" },
  skovvej: { name: "Skovvej", short: "Skov", color: "#F6A309" },
  havnen: { name: "Havnen", short: "Havn", color: "#0E7C7B" },
  service: { name: "Service", short: "Serv", color: "#943700" },
} as const;

type Shift = { id: number; project: keyof typeof PROJECTS; person: number; day: number; from: number; to: number };

const INITIAL: Shift[] = [
  { id: 1, project: "engvej", person: 0, day: 0, from: 7, to: 15 },
  { id: 2, project: "engvej", person: 0, day: 1, from: 7, to: 15 },
  { id: 3, project: "skovvej", person: 0, day: 3, from: 7, to: 15 },
  { id: 15, project: "service", person: 0, day: 4, from: 8, to: 12 },
  { id: 4, project: "engvej", person: 1, day: 0, from: 7, to: 15 },
  { id: 5, project: "havnen", person: 1, day: 2, from: 7, to: 15 },
  { id: 6, project: "havnen", person: 1, day: 3, from: 7, to: 15 },
  { id: 7, project: "engvej", person: 1, day: 4, from: 8, to: 12 },
  { id: 8, project: "skovvej", person: 2, day: 0, from: 7, to: 15 },
  { id: 9, project: "skovvej", person: 2, day: 1, from: 7, to: 15 },
  { id: 10, project: "skovvej", person: 2, day: 2, from: 7, to: 15 },
  { id: 11, project: "engvej", person: 2, day: 4, from: 7, to: 13 },
  { id: 12, project: "havnen", person: 3, day: 1, from: 7, to: 15 },
  { id: 13, project: "havnen", person: 3, day: 2, from: 7, to: 15 },
  { id: 14, project: "engvej", person: 3, day: 3, from: 7, to: 15 },
];

const pad = (hour: number) => String(hour).padStart(2, "0");

export function HeroPlanner() {
  const [shifts, setShifts] = useState(INITIAL);
  const [drag, setDrag] = useState<{ id: number; dx: number; dy: number } | null>(null);
  const [target, setTarget] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const start = useRef({ x: 0, y: 0 });
  const moved = shifts !== INITIAL;

  function move(id: number, person: number, day: number) {
    const shift = shifts.find((s) => s.id === id);
    if (!shift || (shift.person === person && shift.day === day)) return;
    setShifts((prev) => prev.map((s) => (s.id === id ? { ...s, person, day } : s)));
    setMessage(`${PROJECTS[shift.project].name} er flyttet til ${CREW[person]}, ${DAY_NAMES[day]}`);
  }

  function cellAt(x: number, y: number) {
    return document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-cell]")?.dataset.cell ?? null;
  }

  return (
    <div className="select-none rounded-b-[10px] bg-white font-sans text-on-surface shadow-[0_30px_60px_-30px_rgb(34_24_19/0.45)]">
      <div className="flex items-center justify-between gap-3 border-b border-surface-variant px-3 py-3 sm:px-5">
        <div className="flex items-baseline gap-3">
          <p className="text-[15px] font-bold sm:text-[17px]">Ugeplan</p>
          <p className="text-[13px] text-on-surface-variant">Eksempel<span className="hidden sm:inline"> med fire tømrere</span></p>
        </div>
        {moved ? (
          <button
            type="button"
            onClick={() => { setShifts(INITIAL); setMessage("Ugeplanen er nulstillet"); }}
            className="rounded-lg border border-outline-variant px-3 py-1.5 text-[13px] font-medium text-on-surface-variant hover:bg-surface-container-low"
          >
            Nulstil
          </button>
        ) : (
          <p className="flex items-center gap-2 whitespace-nowrap rounded-lg bg-primary px-3 py-1.5 text-[13px] font-semibold text-white">
            <span className="hidden sm:inline">Prøv selv:</span> Træk en vagt
          </p>
        )}
      </div>

      <div className="grid grid-cols-[52px_repeat(5,minmax(0,1fr))] sm:grid-cols-[132px_repeat(5,minmax(0,1fr))]">
        <div />
        {DAYS.map((day) => (
          <div key={day} className="border-l border-surface-variant py-2 text-center text-[11px] font-medium text-on-surface-variant sm:text-[12px]">
            {day}
          </div>
        ))}
        {CREW.map((name, person) => {
          const hours = shifts.filter((s) => s.person === person).reduce((sum, s) => sum + s.to - s.from, 0);
          return (
            <div key={name} className="contents">
              <div className="flex flex-col justify-center border-t border-surface-variant px-2 sm:px-5">
                <p className="text-[12px] font-semibold sm:text-[14px]">{name}</p>
                <p className="text-[11px] tabular-nums text-on-surface-variant sm:text-[12px]">
                  {hours} t<span className="hidden sm:inline"> planlagt</span>
                </p>
              </div>
              {DAYS.map((day, dayIndex) => {
                const key = `${person}-${dayIndex}`;
                return (
                  <div
                    key={day}
                    data-cell={key}
                    className={clsx(
                      "flex min-h-[64px] min-w-0 flex-col gap-1 border-l border-t border-surface-variant p-1 transition-colors sm:min-h-[72px] sm:p-1.5",
                      target === key && "bg-primary-fixed"
                    )}
                  >
                    {shifts.filter((s) => s.person === person && s.day === dayIndex).map((shift) => {
                      const project = PROJECTS[shift.project];
                      const dragging = drag?.id === shift.id;
                      return (
                        <button
                          key={shift.id}
                          type="button"
                          aria-label={`${project.name}, ${name}, ${DAY_NAMES[dayIndex]}, ${shift.to - shift.from} timer. Flyt med piletasterne.`}
                          onPointerDown={(event) => {
                            if (event.button !== 0) return;
                            event.currentTarget.setPointerCapture(event.pointerId);
                            start.current = { x: event.clientX, y: event.clientY };
                            setDrag({ id: shift.id, dx: 0, dy: 0 });
                          }}
                          onPointerMove={(event) => {
                            if (!dragging) return;
                            setDrag({ id: shift.id, dx: event.clientX - start.current.x, dy: event.clientY - start.current.y });
                            setTarget(cellAt(event.clientX, event.clientY));
                          }}
                          onPointerUp={(event) => {
                            if (!dragging) return;
                            const cell = cellAt(event.clientX, event.clientY);
                            if (cell) {
                              const [p, d] = cell.split("-").map(Number);
                              move(shift.id, p, d);
                            }
                            setDrag(null);
                            setTarget(null);
                          }}
                          onPointerCancel={() => { setDrag(null); setTarget(null); }}
                          onKeyDown={(event) => {
                            const step = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[event.key];
                            if (!step) return;
                            event.preventDefault();
                            const p = Math.min(CREW.length - 1, Math.max(0, person + step[0]));
                            const d = Math.min(DAYS.length - 1, Math.max(0, dayIndex + step[1]));
                            move(shift.id, p, d);
                            // The block remounts in its new cell, so hand focus back to it.
                            requestAnimationFrame(() => document.getElementById(`vagt-${shift.id}`)?.focus());
                          }}
                          id={`vagt-${shift.id}`}
                          className={clsx(
                            "w-full cursor-grab touch-none rounded-[6px] border border-l-[3px] border-[#E3E5E8] bg-white px-1 py-1 text-left sm:rounded-[9px] sm:border-l-4 sm:px-2.5 sm:py-1.5",
                            "focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary",
                            dragging ? "pointer-events-none relative z-20 cursor-grabbing shadow-xl" : "hover:border-outline-variant hover:shadow-sm"
                          )}
                          style={{
                            borderLeftColor: project.color,
                            transform: dragging && drag ? `translate(${drag.dx}px, ${drag.dy}px) rotate(1.5deg)` : undefined,
                          }}
                        >
                          <span className="block truncate text-[10px] font-semibold sm:text-[13px]"><span className="sm:hidden">{project.short}</span><span className="hidden sm:inline">{project.name}</span></span>
                          <span className="block truncate text-[10px] tabular-nums text-on-surface-variant sm:text-[12px]">
                            {pad(shift.from)}<span className="hidden sm:inline">:00</span>–{pad(shift.to)}<span className="hidden sm:inline">:00</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
      <p aria-live="polite" className="sr-only">{message}</p>
    </div>
  );
}
