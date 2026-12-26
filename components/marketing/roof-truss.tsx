/**
 * A W-truss drawn over the hero's week plan, so the plan reads as the house
 * standing under the roof. Members draw in once on load: bottom chord,
 * rafters, then webs - the order a truss is actually laid out.
 */
type Member = { d: string; width: number; delay: number };

const MEMBERS: Member[] = [
  { d: "M70 262 H1130", width: 20, delay: 0.1 },
  { d: "M400 262 L322 146", width: 13, delay: 0.95 },
  { d: "M800 262 L878 146", width: 13, delay: 0.95 },
  { d: "M400 262 L600 34", width: 13, delay: 1.1 },
  { d: "M800 262 L600 34", width: 13, delay: 1.1 },
  { d: "M8 278 L606 24", width: 22, delay: 0.5 },
  { d: "M1192 278 L594 24", width: 22, delay: 0.5 },
];

const PLATES: [number, number, number][] = [
  [400, 262, 0], [800, 262, 0], [322, 146, -23], [878, 146, 23], [600, 34, 0], [70, 256, 0], [1130, 256, 0],
];

function Frame({ fill, edge, delayOffset = 0 }: { fill: string; edge: string; delayOffset?: number }) {
  return (
    <>
      {MEMBERS.map((member) => (
        <g key={member.d} fill="none">
          <path d={member.d} pathLength={1} stroke={edge} strokeWidth={member.width} className="mk-draw" style={{ animationDelay: `${member.delay + delayOffset}s` }} />
          <path d={member.d} pathLength={1} stroke={fill} strokeWidth={member.width - 3} className="mk-draw" style={{ animationDelay: `${member.delay + delayOffset}s` }} />
        </g>
      ))}
    </>
  );
}

export function RoofTruss({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 1200 296" className={className} aria-hidden="true">
      {/* The next truss in the row, seen behind the first. */}
      <g transform="translate(36 -2) scale(0.94)">
        <Frame fill="#f8e8c8" edge="#e3c797" delayOffset={0.35} />
      </g>
      <Frame fill="#f0cd8d" edge="#b98742" />
      <g className="mk-fade" style={{ animationDelay: "1.7s" }}>
        {PLATES.map(([x, y, angle]) => (
          <g key={`${x}-${y}`} transform={`translate(${x} ${y}) rotate(${angle})`}>
            <rect x="-21" y="-11" width="42" height="22" rx="1.5" fill="#c9cdd1" stroke="#8b9096" />
            {[-13, -4.5, 4.5, 13].map((dx) =>
              [-5, 5].map((dy) => <circle key={`${dx}${dy}`} cx={dx} cy={dy} r="1.3" fill="#6d7278" />)
            )}
          </g>
        ))}
      </g>
    </svg>
  );
}
