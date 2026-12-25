import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { BonusOverview } from "./bonus-overview";
import type { ActiveProjectBonusSummary } from "@/lib/data/dashboard";

function summary(overrides: Partial<ActiveProjectBonusSummary>): ActiveProjectBonusSummary {
  return {
    id: 1,
    name: "Projekt",
    targetMinutes: 600,
    usedMinutes: 120,
    percentUsed: 20,
    potentialBonusMinutes: 480,
    overTargetMinutes: 0,
    status: "on-track",
    ...overrides,
  };
}

describe("BonusOverview", () => {
  it("shows an empty state when no active project has a target set", () => {
    render(<BonusOverview projects={[]} />);
    expect(screen.getByText("Intet tidsmål sat på et aktivt projekt endnu.")).toBeInTheDocument();
  });

  it("shows an on-track project's remaining hours and omits the headline sentence when nothing is on track", () => {
    render(
      <BonusOverview
        projects={[summary({ id: 1, name: "Tag over Hovedet", status: "over-target", overTargetMinutes: 60, percentUsed: 110 })]}
      />
    );
    expect(screen.getByText("1,0 t over tidsmål")).toBeInTheDocument();
    expect(screen.queryByText(/potentiel bonus/)).not.toBeInTheDocument();
  });

  it("sorts an over-target project before an on-track one, and renders the aggregate headline for the on-track one", () => {
    render(
      <BonusOverview
        projects={[
          summary({ id: 1, name: "Projekt A (on-track)", status: "on-track", potentialBonusMinutes: 480, percentUsed: 20 }),
          summary({ id: 2, name: "Projekt B (over)", status: "over-target", overTargetMinutes: 60, percentUsed: 110 }),
        ]}
      />
    );

    expect(screen.getByText(/8,0 timer/)).toBeInTheDocument();
    expect(screen.getByText(/potentiel bonus på tværs af 1 projekt,/)).toBeInTheDocument();

    const text = document.body.textContent ?? "";
    expect(text.indexOf("Projekt B (over)")).toBeLessThan(text.indexOf("Projekt A (on-track)"));
  });
});
