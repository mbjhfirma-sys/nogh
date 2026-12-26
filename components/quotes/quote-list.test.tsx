import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { formatCopenhagenDayLabel } from "@/lib/time";
import { QuoteList, type QuoteListRow } from "./quote-list";

const sentAt = new Date("2026-01-10T10:00:00");

const rows: QuoteListRow[] = [
  {
    quote: {
      id: 1,
      quoteNumber: "2026-0001",
      version: 2,
      title: "Nyt køkken",
      status: "sent",
      sentAt,
    },
    customerName: "Hansen Tømrer ApS",
    totalInclVat: 12500,
    isOverdue: false,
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
    totalInclVat: 8000,
    isOverdue: false,
  },
];

describe("QuoteList", () => {
  it("renders each quote's number, version, title, customer, status badge and total", () => {
    render(<QuoteList rows={rows} />);
    expect(screen.getByText("2026-0001 · v2")).toBeInTheDocument();
    expect(screen.getByText("2026-0002 · v1")).toBeInTheDocument();
    expect(screen.getByText("Nyt køkken")).toBeInTheDocument();
    expect(screen.getByText("Terrasse")).toBeInTheDocument();
    expect(screen.getByText("Hansen Tømrer ApS")).toBeInTheDocument();
    expect(screen.getByText("Sendt")).toBeInTheDocument();
    expect(screen.getByText("Kladde")).toBeInTheDocument();
    expect(screen.getByText("12.500 kr.")).toBeInTheDocument();
    expect(screen.getByText("8.000 kr.")).toBeInTheDocument();
  });

  it("shows the sent date for a sent quote, and a dash for one never sent", () => {
    render(<QuoteList rows={rows} />);
    expect(screen.getByText(formatCopenhagenDayLabel(sentAt))).toBeInTheDocument();
    expect(screen.getByText("—")).toBeInTheDocument();
  });

  it("links each row to its quote detail page", () => {
    render(<QuoteList rows={rows} />);
    expect(screen.getByText("2026-0001 · v2").closest("a")).toHaveAttribute("href", "/tilbud/1");
    expect(screen.getByText("2026-0002 · v1").closest("a")).toHaveAttribute("href", "/tilbud/2");
  });

  it("shows a clear empty state when there are no quotes", () => {
    render(<QuoteList rows={[]} />);
    expect(screen.getByText("Ingen tilbud endnu.")).toBeInTheDocument();
  });

  it("renders a 'Nyt tilbud' button linking to the creation flow", () => {
    render(<QuoteList rows={rows} />);
    expect(screen.getByText("Nyt tilbud").closest("a")).toHaveAttribute("href", "/tilbud/ny");
  });

  it("highlights an overdue row with the error treatment and badge, leaving other rows alone", () => {
    const overdueRows: QuoteListRow[] = [
      { ...rows[0], isOverdue: true },
      { ...rows[1], isOverdue: false },
    ];
    render(<QuoteList rows={overdueRows} />);

    expect(screen.getByText("Opfølgning overskredet")).toBeInTheDocument();
    expect(screen.getAllByText("Opfølgning overskredet")).toHaveLength(1);

    const overdueRowEl = screen.getByText("2026-0001 · v2").closest("tr");
    expect(overdueRowEl).toHaveClass("border-error/60", "bg-error-container/20");

    const okRowEl = screen.getByText("2026-0002 · v1").closest("tr");
    expect(okRowEl).not.toHaveClass("border-error/60");
  });

  it("shows no overdue badge when no row is overdue", () => {
    render(<QuoteList rows={rows} />);
    expect(screen.queryByText("Opfølgning overskredet")).not.toBeInTheDocument();
  });
});
