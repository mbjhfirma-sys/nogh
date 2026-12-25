import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { QuoteList, type QuoteListRow } from "./quote-list";

const rows: QuoteListRow[] = [
  {
    quote: {
      id: 1,
      quoteNumber: "2026-0001",
      version: 1,
      title: "Nyt køkken",
      status: "sent",
      sentAt: new Date("2026-01-10T10:00:00"),
    },
    customerName: "Hansen Tømrer ApS",
    sellTotal: 12500,
  },
  {
    quote: {
      id: 2,
      quoteNumber: "2026-0002",
      version: 1,
      title: "Terrasse",
      status: "draft",
      sentAt: null,
    },
    customerName: "Mette Nielsen",
    sellTotal: 8000,
  },
];

describe("QuoteList", () => {
  it("renders each quote's number, customer, status badge and sell total", () => {
    render(<QuoteList rows={rows} />);
    expect(screen.getByText(/2026-0001/)).toBeInTheDocument();
    expect(screen.getByText("Hansen Tømrer ApS")).toBeInTheDocument();
    expect(screen.getByText("Sendt")).toBeInTheDocument();
    expect(screen.getByText("Kladde")).toBeInTheDocument();
    expect(screen.getByText("12.500 kr.")).toBeInTheDocument();
  });

  it("links each row to its quote detail page", () => {
    render(<QuoteList rows={rows} />);
    expect(screen.getByText(/2026-0001/).closest("a")).toHaveAttribute("href", "/tilbud/1");
    expect(screen.getByText(/2026-0002/).closest("a")).toHaveAttribute("href", "/tilbud/2");
  });

  it("shows a clear empty state when there are no quotes", () => {
    render(<QuoteList rows={[]} />);
    expect(screen.getByText("Ingen tilbud endnu.")).toBeInTheDocument();
  });

  it("renders a 'Nyt tilbud' button linking to the creation flow", () => {
    render(<QuoteList rows={rows} />);
    expect(screen.getByText("Nyt tilbud").closest("a")).toHaveAttribute("href", "/tilbud/ny");
  });
});
