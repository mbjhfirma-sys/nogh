import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { AssignmentDialog } from "./assignment-dialog";

vi.mock("@/app/(owner)/kalender/actions", () => ({
  createScheduleEntryAction: vi.fn(),
  moveScheduleEntryAction: vi.fn(),
  deleteScheduleEntryAction: vi.fn(),
}));

const carpenters = [{ id: 10, name: "Jens" }];
const projects = [{ id: 1, name: "Testprojekt" }];

describe("AssignmentDialog - proactive conflict warning", () => {
  it("warns when the new shift's default time overlaps an existing entry for the same carpenter and day", () => {
    const entries = [
      { id: 5, projectId: 1, projectName: "Testprojekt", userId: 10, userName: "Jens", date: "2026-09-09", startTime: "08:00", endTime: "12:00" },
    ];
    render(
      <AssignmentDialog
        state={{ mode: "create", userId: 10, date: "2026-09-09" }}
        carpenters={carpenters}
        projects={projects}
        entries={entries}
        onClose={() => {}}
        onSaved={() => {}}
        onDeleted={() => {}}
      />
    );
    expect(screen.getByText(/overlapper en anden vagt/i)).toBeInTheDocument();
  });

  it("shows no warning when the carpenter has no overlapping shift", () => {
    const entries = [
      { id: 5, projectId: 1, projectName: "Testprojekt", userId: 10, userName: "Jens", date: "2026-09-10", startTime: "08:00", endTime: "12:00" },
    ];
    render(
      <AssignmentDialog
        state={{ mode: "create", userId: 10, date: "2026-09-09" }}
        carpenters={carpenters}
        projects={projects}
        entries={entries}
        onClose={() => {}}
        onSaved={() => {}}
        onDeleted={() => {}}
      />
    );
    expect(screen.queryByText(/overlapper en anden vagt/i)).not.toBeInTheDocument();
  });

  it("editing a shift does not warn against its own unchanged time", () => {
    const entry = {
      id: 5,
      projectId: 1,
      projectName: "Testprojekt",
      userId: 10,
      userName: "Jens",
      date: "2026-09-09",
      startTime: "08:00",
      endTime: "12:00",
    };
    render(
      <AssignmentDialog
        state={{ mode: "edit", entry }}
        carpenters={carpenters}
        projects={projects}
        entries={[entry]}
        onClose={() => {}}
        onSaved={() => {}}
        onDeleted={() => {}}
      />
    );
    expect(screen.queryByText(/overlapper en anden vagt/i)).not.toBeInTheDocument();
  });

  it("defaults to no entries when the prop is omitted, showing no warning", () => {
    render(
      <AssignmentDialog
        state={{ mode: "create", userId: 10, date: "2026-09-09" }}
        carpenters={carpenters}
        projects={projects}
        onClose={() => {}}
        onSaved={() => {}}
        onDeleted={() => {}}
      />
    );
    expect(screen.queryByText(/overlapper en anden vagt/i)).not.toBeInTheDocument();
  });
});
