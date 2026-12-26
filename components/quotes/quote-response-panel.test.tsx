import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { QuoteResponsePanel } from "./quote-response-panel";
import type { Quote } from "@/lib/data/quotes";

function respondedQuote(overrides: Partial<Quote>) {
  return {
    status: "accepted" as const,
    respondedByName: "Mette Nielsen",
    // 23:30 UTC on 30 June is already 1 July, 01:30, in Copenhagen.
    respondedAt: new Date("2026-06-30T23:30:00Z"),
    rejectionReason: null,
    projectId: null,
    ...overrides,
  };
}

describe("QuoteResponsePanel", () => {
  it("shows who accepted, when (Copenhagen time), and a link to the created project", () => {
    render(<QuoteResponsePanel quote={respondedQuote({ projectId: 42 })} />);

    expect(screen.getByText("Mette Nielsen")).toBeInTheDocument();
    expect(screen.getByText(/1\. Jul.* kl\. 01:30/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /projekt/i })).toHaveAttribute("href", "/projekter/42");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("warns when an accepted quote has no project", () => {
    render(<QuoteResponsePanel quote={respondedQuote({ projectId: null })} />);

    expect(screen.getByRole("alert")).toHaveTextContent(/ikke knyttet et projekt/i);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("shows the reason for a rejected quote, with no project link or warning", () => {
    render(<QuoteResponsePanel quote={respondedQuote({ status: "rejected", rejectionReason: "For dyrt" })} />);

    expect(screen.getByText("Mette Nielsen")).toBeInTheDocument();
    expect(screen.getByText("For dyrt")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it.each(["draft", "sent"] as const)("renders nothing for a %s quote", (status) => {
    const { container } = render(
      <QuoteResponsePanel quote={respondedQuote({ status, respondedByName: null, respondedAt: null })} />
    );
    expect(container).toBeEmptyDOMElement();
  });
});
