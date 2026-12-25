import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { computeQuoteTotals, type QuoteLineItemInput } from "@/lib/quote-calculations";
import { QuoteTotalsCard } from "./quote-totals-card";

// Review Focus worked example (verbatim from lib/quote-calculations.test.ts).
const workedExample: QuoteLineItemInput[] = [
  { quantity: 120, costPricePerUnit: 300, sellPricePerUnit: 550 },
  { quantity: 1, costPricePerUnit: 40000, sellPricePerUnit: 52000 },
  { quantity: 1, costPricePerUnit: 8000, sellPricePerUnit: 10000 },
  { quantity: 1, costPricePerUnit: 2000, sellPricePerUnit: 3000 },
];

describe("QuoteTotalsCard", () => {
  it("renders the worked example's totals with no discount", () => {
    const totals = computeQuoteTotals(workedExample, null);
    render(<QuoteTotalsCard totals={totals} />);

    expect(screen.getByText("86.000 kr.")).toBeInTheDocument();
    expect(screen.getAllByText("131.000 kr.").length).toBeGreaterThan(0);
    expect(screen.getByText("45.000 kr.")).toBeInTheDocument();
    expect(screen.getByText("34,4%")).toBeInTheDocument();
    expect(screen.getByText("32.750 kr.")).toBeInTheDocument();
    expect(screen.getByText("163.750 kr.")).toBeInTheDocument();
  });

  it("renders the worked example's totals with a 10% discount, on the discounted (not pre-discount) basis", () => {
    const totals = computeQuoteTotals(workedExample, 10);
    render(<QuoteTotalsCard totals={totals} />);

    expect(screen.getByText("86.000 kr.")).toBeInTheDocument();
    expect(screen.getByText("117.900 kr.")).toBeInTheDocument();
    expect(screen.getByText("31.900 kr.")).toBeInTheDocument();
    expect(screen.getByText("27,1%")).toBeInTheDocument();
    expect(screen.getByText("29.475 kr.")).toBeInTheDocument();
    expect(screen.getByText("147.375 kr.")).toBeInTheDocument();
  });
});
