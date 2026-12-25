import { SignupButtons } from "./brand";

const FRAMES = [
  { scale: 0.34, color: "#43240f" },
  { scale: 0.48, color: "#553014" },
  { scale: 0.68, color: "#74451f" },
  { scale: 0.96, color: "#a06a34" },
];

/** A run of rafters behind the closing call to action. */
export function ClosingCta({ title, text }: { title: string; text: string }) {
  return (
    <section className="relative overflow-hidden bg-mk-tar text-white">
      {/* Looking down the length of the house: frames shrink toward one point. */}
      <svg viewBox="0 0 640 460" preserveAspectRatio="xMidYMax meet" className="absolute inset-y-0 right-0 hidden h-full w-[54%] lg:block" aria-hidden="true">
        {FRAMES.map(({ scale, color }) => (
          <g key={scale} transform={`translate(${340 * (1 - scale)} ${330 * (1 - scale)}) scale(${scale})`} fill="none" stroke={color} strokeWidth="17">
            <path d="M90 520V222M610 520V222M66 222H634M52 238 350 34 648 238M240 222 350 42 460 222" />
          </g>
        ))}
      </svg>
      <div className="relative mx-auto max-w-[1240px] px-5 py-24 md:px-8 md:py-32">
        <h2 className="max-w-[15ch] text-balance font-serif text-[clamp(2.375rem,5vw,4rem)] font-[380] leading-[1.06] tracking-[-0.025em]">{title}</h2>
        <p className="mt-6 max-w-[44ch] text-mk-lead text-white/80">{text}</p>
        <SignupButtons dark className="mt-10" />
      </div>
    </section>
  );
}
