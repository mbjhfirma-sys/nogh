import { describe, it, expect, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { CarpenterProjectTabs } from "./project-tabs";

vi.mock("next/navigation", () => ({ usePathname: () => "/mine-projekter/1/overblik" }));

describe("CarpenterProjectTabs", () => {
  it("does not render a Timer tab by default", () => {
    cleanup();
    render(<CarpenterProjectTabs projectId={1} />);
    expect(screen.queryByText("Timer")).not.toBeInTheDocument();
  });

  it("renders a Timer tab right after Kvalitetssikring when showTimer is true", () => {
    cleanup();
    render(<CarpenterProjectTabs projectId={1} showTimer />);
    const labels = screen.getAllByRole("link").map((el) => el.textContent);
    expect(labels).toEqual(["Overblik", "Opgaver", "Materialer", "Kvalitetssikring", "Timer", "Dokumenter", "Noter"]);
  });
});
