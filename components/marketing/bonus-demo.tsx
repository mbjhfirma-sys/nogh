"use client";

import { useState } from "react";
import { clsx } from "clsx";
import { computeBonusAmount, computeTimeBalance } from "@/lib/time-balance";

/** Runs on the app's own calculation (lib/time-balance.ts), so the demo can
 * never promise something the product would work out differently. */
const TARGET_HOURS = 120;
const EXTRA_HOURS = 14;
const EXAMPLE_RATE = 150;
const MAX_HOURS = 140;

const kr = (amount: number) => `${Math.round(amount).toLocaleString("da-DK")} kr.`;

export function BonusDemo() {
  const [hours, setHours] = useState(88);
  const [extra, setExtra] = useState(false);
  const balance = computeTimeBalance(TARGET_HOURS * 60, hours * 60, extra ? EXTRA_HOURS * 60 : 0);
  const bonusHours = balance.potentialBonusMinutes / 60;
  const overHours = balance.hoursOverTargetMinutes / 60;
  const over = overHours > 0;

  return (
    <div className="rounded-2xl bg-white p-6 text-mk-ink sm:p-10">
      <p className="text-[16px] font-medium text-mk-body">Potentiel bonus</p>
      <p className={clsx("mt-1 font-serif text-[clamp(3.25rem,7vw,5.5rem)] font-[380] leading-none tracking-[-0.03em] tabular-nums", over && "text-mk-body")}>
        {kr(computeBonusAmount(balance.potentialBonusMinutes, EXAMPLE_RATE))}
      </p>
      <p className="mt-3 text-[17px]" aria-live="polite">
        {over
          ? `${overHours} timer over timemålet`
          : bonusHours === 0
            ? "Præcis på timemålet"
            : `${bonusHours} timer tilbage af ${TARGET_HOURS}`}
      </p>

      <div className="mt-9">
        <label htmlFor="bonus-timer" className="flex justify-between text-[16px] font-semibold">
          Brugte timer
          <span className="tabular-nums">{hours} t</span>
        </label>
        <div className="relative mt-2">
          <input
            id="bonus-timer"
            type="range"
            min={0}
            max={MAX_HOURS}
            value={hours}
            onChange={(event) => setHours(Number(event.target.value))}
            className="mk-range text-mk-rust"
            style={{ "--mk-pct": `${(hours / MAX_HOURS) * 100}%`, "--mk-range-fill": over ? "#ba1a1a" : "#b23a0e" } as React.CSSProperties}
          />
          <div className="relative h-6 text-[14px] text-mk-body">
            <span className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${(TARGET_HOURS / MAX_HOURS) * 100}%` }}>
              Mål {TARGET_HOURS} t
            </span>
          </div>
        </div>
      </div>

      <label className="mt-6 flex cursor-pointer items-start gap-3 border-t border-mk-line pt-6 text-[16px]">
        <input type="checkbox" checked={extra} onChange={(event) => setExtra(event.target.checked)} className="mt-1 h-5 w-5 shrink-0 accent-mk-rust" />
        <span>
          <span className="font-semibold">Læg {EXTRA_HOURS} timers ekstraarbejde oveni</span>
          <span className="block text-mk-body">
            {extra ? "Bonussen er uændret. Ekstraarbejde tæller for sig selv." : "Se, hvad det gør ved bonussen."}
          </span>
        </span>
      </label>
      <p className="mt-5 text-[14px] text-mk-body">Eksempel med {EXAMPLE_RATE} kr. pr. time. I bestemmer selv satsen.</p>
    </div>
  );
}
