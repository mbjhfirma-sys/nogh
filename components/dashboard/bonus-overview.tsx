import type { CSSProperties } from "react";
import Link from "next/link";
import { Card } from "@/components/ui/card";
import type { ActiveProjectBonusSummary } from "@/lib/data/dashboard";

function formatHours(minutes: number): string {
  return (minutes / 60).toFixed(1).replace(".", ",");
}

/** Over-target first (worst first within that group), then on-track (biggest
 * potential bonus first) - a problem is worth seeing before good news. */
function sortByUrgency(projects: ActiveProjectBonusSummary[]): ActiveProjectBonusSummary[] {
  return [...projects].sort((a, b) => {
    if (a.status !== b.status) return a.status === "over-target" ? -1 : 1;
    return a.status === "over-target" ? b.overTargetMinutes - a.overTargetMinutes : b.potentialBonusMinutes - a.potentialBonusMinutes;
  });
}

export function BonusOverview({ projects }: { projects: ActiveProjectBonusSummary[] }) {
  const sorted = sortByUrgency(projects);
  const onTrack = projects.filter((p) => p.status === "on-track" && p.potentialBonusMinutes > 0);
  const totalPotentialBonusMinutes = onTrack.reduce((sum, p) => sum + p.potentialBonusMinutes, 0);

  return (
    <Card className="p-[18px]">
      <div className="flex justify-between items-center mb-3">
        <span className="text-[14px] font-bold text-on-surface">Bonusoverblik</span>
        <Link href="/projekter" className="text-[11px] font-bold text-primary hover:text-primary-container transition-colors">
          Se alle →
        </Link>
      </div>

      {sorted.length === 0 ? (
        <p className="text-[12.5px] text-on-surface-variant">Intet tidsmål sat på et aktivt projekt endnu.</p>
      ) : (
        <>
          {onTrack.length > 0 && (
            <p className="text-[12.5px] text-on-surface-variant mb-3">
              <span className="font-bold text-on-surface">{formatHours(totalPotentialBonusMinutes)} timer</span> potentiel
              bonus på tværs af {onTrack.length} {onTrack.length === 1 ? "projekt" : "projekter"}, hvis arbejdet stoppede i
              dag.
            </p>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {sorted.map((p) => {
              const over = p.status === "over-target";
              const barPct = Math.min(p.percentUsed, 100);
              return (
                <div key={p.id} className="rounded-lg bg-surface-container-low p-3 min-w-0">
                  <p className="font-body-md text-[12.5px] font-semibold text-on-surface truncate mb-1.5">{p.name}</p>
                  <div className="w-full bg-surface-container h-1.5 rounded-full overflow-hidden mb-1.5">
                    <div
                      className={`animate-nh-grow-pct h-full rounded-full ${over ? "bg-error" : "bg-primary"}`}
                      style={{ "--nh-pct": `${barPct}%` } as CSSProperties}
                    />
                  </div>
                  <div className="flex justify-between items-baseline gap-2">
                    <span className="text-[10.5px] text-on-surface-variant">{p.percentUsed.toFixed(0)}% brugt</span>
                    <span className={`text-[11px] font-semibold ${over ? "text-error" : "text-on-surface-variant"}`}>
                      {over ? `${formatHours(p.overTargetMinutes)} t over tidsmål` : `${formatHours(p.potentialBonusMinutes)} t tilbage`}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </Card>
  );
}
