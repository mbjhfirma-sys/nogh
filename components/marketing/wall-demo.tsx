"use client";

import { useState } from "react";

/** Slide the plasterboard over the open wall; the photo of what is behind it
 * stays. Kvalitetssikring in one gesture. */
function OpenWall() {
  return (
    <>
      <rect width="800" height="460" fill="#e2c790" />
      {[0, 1, 2, 3, 4, 5].map((bay) => (
        <g key={bay} transform={`translate(${24 + bay * 130} 0)`}>
          <rect x="0" y="34" width="102" height="392" fill="#e9b94f" />
          {Array.from({ length: 9 }, (_, i) => (
            <path key={i} d={`M4 ${58 + i * 43}q24 -14 48 0t46 -3`} fill="none" stroke="#cf9a2f" strokeWidth="2.5" opacity="0.75" />
          ))}
        </g>
      ))}
      <rect x="284" y="150" width="102" height="10" fill="#f0cd8d" stroke="#b98742" strokeWidth="2" />
      {[0, 1, 2, 3, 4, 5, 6].map((stud) => (
        <rect key={stud} x={-4 + stud * 130} y="28" width="28" height="404" fill="#f0cd8d" stroke="#b98742" strokeWidth="2" />
      ))}
      <rect x="-4" y="0" width="808" height="30" fill="#f0cd8d" stroke="#b98742" strokeWidth="2" />
      <rect x="-4" y="430" width="808" height="32" fill="#f0cd8d" stroke="#b98742" strokeWidth="2" />
      {/* Cable, box and water pipe: the things you want to find again. */}
      <path d="M340 30V150Q340 250 440 250H596V286" fill="none" stroke="#33363a" strokeWidth="7" />
      <rect x="572" y="284" width="48" height="48" rx="5" fill="#33363a" />
      <circle cx="596" cy="308" r="14" fill="none" stroke="#8b9096" strokeWidth="3" />
      <path d="M205 430V300H150V200" fill="none" stroke="#b5653a" strokeWidth="12" />
      <path d="M205 430V300H150V200" fill="none" stroke="#dc9468" strokeWidth="5" />
    </>
  );
}

export function WallDemo() {
  const [closed, setClosed] = useState(38);
  const edge = (closed / 100) * 800;
  return (
    <div>
      <div className="relative">
        <div className="overflow-hidden rounded-2xl border border-mk-line">
          <svg viewBox="0 0 800 460" className="block w-full" role="img" aria-label="En åben væg med isolering, kabel og vandrør, som gradvist dækkes af gipsplader">
            <OpenWall />
            <g transform={`translate(${edge - 800} 0)`}>
              <rect width="800" height="460" fill="#f1efec" />
              {[266, 533].map((x) => <path key={x} d={`M${x} 0V460`} stroke="#d5d0ca" strokeWidth="3" />)}
              {[14, 252, 280, 519, 547, 786].map((x) =>
                [40, 135, 230, 325, 420].map((y) => <circle key={`${x}-${y}`} cx={x} cy={y} r="3.5" fill="#c4beb7" />)
              )}
              <path d="M799 0V460" stroke="#a9a29a" strokeWidth="4" />
            </g>
          </svg>
        </div>
        <figure className="absolute -bottom-10 right-4 w-[42%] max-w-[270px] rotate-2 rounded-lg bg-white p-2 pb-0 font-sans shadow-[0_20px_40px_-12px_rgb(34_24_19/0.5)] sm:right-8 sm:p-2.5 sm:pb-0">
          <svg viewBox="100 100 560 320" className="block w-full rounded" aria-hidden="true">
            <OpenWall />
          </svg>
          <figcaption className="py-2 text-[12px] font-medium text-on-surface sm:text-[14px]">Badeværelse, før lukning</figcaption>
        </figure>
      </div>
      <div className="mt-16 max-w-[52%] pr-4">
        <label htmlFor="luk-vaeggen" className="text-[16px] font-semibold">Luk væggen</label>
        <input
          id="luk-vaeggen"
          type="range"
          min={0}
          max={100}
          value={closed}
          onChange={(event) => setClosed(Number(event.target.value))}
          className="mk-range mt-1 text-mk-rust"
          style={{ "--mk-pct": `${closed}%` } as React.CSSProperties}
        />
      </div>
    </div>
  );
}
