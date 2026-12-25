"use client";

import { useState } from "react";
import { clsx } from "clsx";

/**
 * Project -> Etape -> Blok, drawn as what it is on site: a row of houses at
 * different stages. Picking a level in the tree lights up the houses it
 * covers and sums their hours, the way the app rolls hours up.
 */
const BLOKS = [
  { id: "a", name: "Blok A", etape: 1, used: 312, target: 320, stage: "Færdig" },
  { id: "b", name: "Blok B", etape: 1, used: 236, target: 320, stage: "Lukket" },
  { id: "c", name: "Blok C", etape: 2, used: 118, target: 300, stage: "Rejst" },
  { id: "d", name: "Blok D", etape: 2, used: 24, target: 300, stage: "Fundament" },
] as const;

type Selection = "all" | 1 | 2 | (typeof BLOKS)[number]["id"];

function covers(selection: Selection, blok: (typeof BLOKS)[number]) {
  return selection === "all" || selection === blok.etape || selection === blok.id;
}

const EDGE = "#b98742";
const PINE = "#f0cd8d";

function Timber({ d, w = 8 }: { d: string; w?: number }) {
  return (
    <g fill="none">
      <path d={d} stroke={EDGE} strokeWidth={w} />
      <path d={d} stroke={PINE} strokeWidth={w - 2.5} />
    </g>
  );
}

function Studs() {
  return (
    <>
      <Timber d="M4 206H156" />
      {[8, 36, 64, 96, 124, 152].map((x) => <Timber key={x} d={`M${x} 104V202`} w={7} />)}
      <Timber d="M64 134H96" w={7} />
    </>
  );
}

/** Each house is drawn in a 160 x 230 box. */
function House({ stage }: { stage: (typeof BLOKS)[number]["stage"] }) {
  return (
    <>
      <rect x="-4" y="210" width="168" height="12" fill="#b9b4ae" />
      {stage === "Færdig" && (
        <>
          <rect x="4" y="96" width="152" height="114" fill="#9c2f17" />
          {Array.from({ length: 12 }, (_, i) => <path key={i} d={`M${16.5 + i * 11.7} 96V210`} stroke="#7f2410" strokeWidth="1.5" />)}
          <path d="M4 98 80 34 156 98Z" fill="#9c2f17" />
          <rect x="112" y="20" width="17" height="52" fill="#77421f" />
          <path d="M-8 106 80 32 168 106" fill="none" stroke="#33363a" strokeWidth="13" />
          <rect x="24" y="128" width="42" height="40" fill="#dfeaf0" stroke="#fff" strokeWidth="5" />
          <path d="M45 128V168M24 148H66" stroke="#fff" strokeWidth="3" />
          <rect x="96" y="128" width="36" height="82" fill="#33464a" stroke="#fff" strokeWidth="5" />
          <circle cx="124" cy="172" r="2.5" fill="#fff" />
        </>
      )}
      {stage === "Lukket" && (
        <>
          <path d="M4 98 80 34 156 98V210H4Z" fill="#dcd6cc" />
          {[126, 154, 182].map((y) => <path key={y} d={`M4 ${y}H156`} stroke="#c3bbae" strokeWidth="1.5" strokeDasharray="7 5" />)}
          {[14, 81, 146].map((x) => <Timber key={x} d={`M${x} 100V210`} w={5} />)}
          <path d="M-8 106 80 32 168 106" fill="none" stroke="#33363a" strokeWidth="13" />
          <rect x="24" y="128" width="42" height="40" fill="#5d5046" />
          <rect x="96" y="128" width="36" height="82" fill="#5d5046" />
        </>
      )}
      {stage === "Rejst" && (
        <>
          <Studs />
          <Timber d="M58 102 80 40 102 102" w={6} />
          <Timber d="M0 102H160" w={9} />
          <Timber d="M-8 109 83 33" w={10} />
          <Timber d="M168 109 77 33" w={10} />
        </>
      )}
      {stage === "Fundament" && (
        <>
          <Timber d="M4 206H156" />
          <Timber d="M8 104V202M36 104V202M64 104V202" w={7} />
          <Timber d="M4 102H68" />
          <Timber d="M96 198H156M96 190H148M100 182H156" w={7} />
        </>
      )}
    </>
  );
}

export function ProjectHouses() {
  const [selection, setSelection] = useState<Selection>("all");
  const chosen = BLOKS.filter((blok) => covers(selection, blok));
  const used = chosen.reduce((sum, blok) => sum + blok.used, 0);
  const target = chosen.reduce((sum, blok) => sum + blok.target, 0);
  const title =
    selection === "all" ? "Rækkehusene, Engvej" : typeof selection === "number" ? `Etape ${selection}` : chosen[0].name;

  function row(value: Selection, label: string, depth: 0 | 1 | 2) {
    const active = selection === value;
    return (
      <button
        key={label}
        type="button"
        aria-pressed={active}
        onClick={() => setSelection(value)}
        className={clsx(
          "flex min-h-[46px] w-full items-center rounded-lg pr-4 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-mk-rust",
          depth === 0 && "pl-4 text-[17px] font-semibold",
          depth === 1 && "pl-9 text-[16px] font-medium",
          depth === 2 && "pl-14 text-[16px]",
          active ? "bg-mk-ink text-white" : "hover:bg-mk-pine-light"
        )}
      >
        {label}
      </button>
    );
  }

  return (
    <div className="grid gap-10 lg:grid-cols-[300px_1fr] lg:gap-14">
      <div className="flex flex-col gap-0.5">
        {row("all", "Rækkehusene, Engvej", 0)}
        {([1, 2] as const).map((etape) => (
          <div key={etape}>
            {row(etape, `Etape ${etape}`, 1)}
            {BLOKS.filter((blok) => blok.etape === etape).map((blok) => row(blok.id, blok.name, 2))}
          </div>
        ))}
      </div>

      <div className="min-w-0">
        <svg viewBox="0 0 800 250" className="w-full" role="group" aria-label="Fire rækkehuse på forskellige stadier af byggeriet">
          <path d="M0 222H800" stroke="#221813" strokeWidth="3" />
          {BLOKS.map((blok, index) => (
            <g
              key={blok.id}
              transform={`translate(${22 + index * 200} 0)`}
              onClick={() => setSelection(blok.id)}
              className="cursor-pointer transition-opacity duration-300"
              opacity={covers(selection, blok) ? 1 : 0.18}
            >
              <rect x="-10" y="0" width="180" height="222" fill="transparent" />
              <House stage={blok.stage} />
            </g>
          ))}
        </svg>
        <div className="grid grid-cols-4 text-center text-[13px] font-medium sm:text-[15px]" aria-hidden="true">
          {BLOKS.map((blok) => (
            <span key={blok.id} className={clsx("transition-opacity duration-300", !covers(selection, blok) && "opacity-30")}>{blok.name}</span>
          ))}
        </div>

        <div className="mt-8 border-t border-mk-line pt-6" aria-live="polite">
          <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
            <p className="text-[17px] font-semibold">{title}</p>
            <p className="text-[17px] text-mk-body">
              <span className="font-serif text-[32px] text-mk-ink">{used.toLocaleString("da-DK")}</span> af {target.toLocaleString("da-DK")} timer brugt
            </p>
          </div>
          <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-mk-line">
            <div className="h-full rounded-full bg-mk-rust transition-[width] duration-500 ease-out motion-reduce:transition-none" style={{ width: `${(used / target) * 100}%` }} />
          </div>
        </div>
      </div>
    </div>
  );
}
