import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { QuoteViewCountBadge } from "./quote-view-count-badge";

describe("QuoteViewCountBadge", () => {
  it("renders nothing when viewCount is 0", () => {
    const { container } = render(<QuoteViewCountBadge viewCount={0} lastViewedAt={null} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("shows the view count and last-viewed date when viewCount is positive", () => {
    render(<QuoteViewCountBadge viewCount={3} lastViewedAt={new Date("2026-03-05T10:00:00Z")} />);
    expect(screen.getByText(/Set 3 gange/)).toBeInTheDocument();
  });

  it("uses singular wording for exactly one view", () => {
    render(<QuoteViewCountBadge viewCount={1} lastViewedAt={new Date("2026-03-05T10:00:00Z")} />);
    expect(screen.getByText(/Set 1 gang\b/)).toBeInTheDocument();
  });
});
