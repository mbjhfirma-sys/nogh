"use client";

import { useState } from "react";
import Link from "next/link";
import { buttonClasses } from "./brand";
import { PRICING_TIERS, formatKr } from "./pricing";

const MAX_CREW = 30;

export function PriceCalculator() {
  const [crew, setCrew] = useState(8);
  const tier = PRICING_TIERS.find((t) => t.maxCarpenters === null || crew <= t.maxCarpenters) ?? PRICING_TIERS[PRICING_TIERS.length - 1];
  const seats = crew * tier.pricePerActiveCarpenter;

  return (
    <div className="grid overflow-hidden rounded-2xl lg:grid-cols-[1.25fr_1fr]">
      <div className="flex flex-col justify-center bg-mk-pine p-7 sm:p-12">
        <label htmlFor="antal-toemrere" className="font-serif text-mk-h3">Hvor mange tømrere er&nbsp;I?</label>
        <p className="mt-6 font-serif text-[clamp(4rem,9vw,7rem)] font-[380] leading-none tracking-[-0.03em] tabular-nums" aria-hidden="true">
          {crew}{crew === MAX_CREW && "+"}
        </p>
        <input
          id="antal-toemrere"
          type="range"
          min={1}
          max={MAX_CREW}
          value={crew}
          onChange={(event) => setCrew(Number(event.target.value))}
          className="mk-range mt-6"
          style={{ "--mk-pct": `${((crew - 1) / (MAX_CREW - 1)) * 100}%`, "--mk-range-rest": "#d3a65c" } as React.CSSProperties}
        />
      </div>
      <div className="flex flex-col justify-center bg-mk-tar p-7 text-white sm:p-12">
        <p className="text-[17px] text-white/80">I passer til {tier.name}</p>
        <p className="mt-2 font-serif text-[clamp(2.5rem,4.5vw,3.5rem)] font-[380] leading-none tracking-[-0.02em] tabular-nums" aria-live="polite">
          {formatKr(tier.basePricePerMonth + seats)}
        </p>
        <p className="mt-2 text-[16px] text-white/80">om måneden</p>
        <dl className="mt-7 flex flex-col gap-2.5 border-t border-white/20 pt-6 text-[16px]">
          <div className="flex justify-between gap-4">
            <dt className="text-white/80">Grundgebyr</dt>
            <dd>{formatKr(tier.basePricePerMonth)}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-white/80">{crew} × {formatKr(tier.pricePerActiveCarpenter)}</dt>
            <dd>{formatKr(seats)}</dd>
          </div>
        </dl>
        <Link href="/opret-konto" className={`mt-8 ${buttonClasses("primary")}`}>Prøv gratis</Link>
      </div>
    </div>
  );
}
