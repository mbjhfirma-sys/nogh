import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { PublicQuoteView } from "./public-quote-view";
import type { Quote, QuoteLineItem } from "@/lib/data/quotes";

function lineItem(overrides: Partial<QuoteLineItem> = {}): QuoteLineItem {
  return {
    id: 1,
    organizationId: 1,
    quoteId: 1,
    position: 0,
    description: "Terrassebrædder",
    category: null,
    quantity: 1,
    unit: "stk",
    costPricePerUnit: 876,
    sellPricePerUnit: 543,
    sectionName: null,
    needsPricing: false,
    catalogItemId: null,
    createdAt: new Date(),
    ...overrides,
  };
}

function baseQuote(overrides: Partial<Quote> = {}): Quote {
  return {
    id: 1,
    organizationId: 1,
    customerId: 1,
    customerAddressId: null,
    quoteNumber: "2026-0001",
    version: 1,
    title: "Terrasse",
    status: "sent",
    discountPercent: null,
    accessToken: "tok",
    sentAt: new Date(),
    respondedAt: null,
    respondedByName: null,
    respondedByIp: null,
    rejectionReason: null,
    followUpAt: null,
    projectId: null,
    viewCount: 0,
    lastViewedAt: null,
    template: "standard",
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as Quote;
}

describe("PublicQuoteView", () => {
  it("renders the quote number, title, customer name, line items and totals", () => {
    render(
      <PublicQuoteView
        quote={{
          ...baseQuote(),
          lineItems: [lineItem()],
          organizationName: "Hansens Snedkeri",
          customerName: "Mette Nielsen",
          customerAddress: "Skovvej 12, 2100 København Ø",
        }}
      />
    );

    expect(screen.getByText(/2026-0001/)).toBeInTheDocument();
    expect(screen.getByText("Hansens Snedkeri")).toBeInTheDocument();
    expect(screen.getByText("Terrasse")).toBeInTheDocument();
    expect(screen.getByText("Mette Nielsen")).toBeInTheDocument();
    expect(screen.getByText("Terrassebrædder")).toBeInTheDocument();
  });

  it("never renders the cost price or dækningsgrad anywhere - only sell-side numbers reach the customer", () => {
    // Both numbers stay under 1000 so Danish "." thousands-grouping can't
    // split a number and hide a real match/non-match - same reasoning as
    // lib/quote-pdf.test.ts's own anti-leak test.
    const { container } = render(
      <PublicQuoteView
        quote={{
          ...baseQuote(),
          lineItems: [lineItem({ costPricePerUnit: 876, sellPricePerUnit: 543 })],
          organizationName: "Hansens Snedkeri",
          customerName: "Mette Nielsen",
          customerAddress: "Skovvej 12, 2100 København Ø",
        }}
      />
    );

    // Sanity check first: the sell-side number really is rendered, so the
    // absence check below isn't vacuously passing against empty output.
    expect(container.textContent).toContain("543");
    expect(container.textContent).not.toContain("876");
    expect(container.textContent?.toLowerCase()).not.toContain("dækning");
    expect(container.textContent?.toLowerCase()).not.toContain("kostpris");
  });

  it("renders a section heading above items that share a sectionName", () => {
    render(
      <PublicQuoteView
        quote={{
          ...baseQuote(),
          lineItems: [
            lineItem({ description: "Fliser", sectionName: "Materialer" }),
            lineItem({ description: "Arbejdsløn", sectionName: null }),
          ],
          organizationName: "Hansens Snedkeri",
          customerName: "Mette Nielsen",
          customerAddress: null,
        }}
      />
    );

    expect(screen.getByText("Materialer")).toBeInTheDocument();
  });

  it("renders no section heading when no line item has a sectionName (pre-existing quote)", () => {
    const { container } = render(
      <PublicQuoteView
        quote={{
          ...baseQuote(),
          lineItems: [
            lineItem({ description: "Træ", sectionName: null }),
            lineItem({ description: "Søm", sectionName: null }),
          ],
          organizationName: "Hansens Snedkeri",
          customerName: "Mette Nielsen",
          customerAddress: null,
        }}
      />
    );

    expect(container.textContent).not.toContain("Materialer");
    expect(screen.getByText("Træ")).toBeInTheDocument();
    expect(screen.getByText("Søm")).toBeInTheDocument();
  });

  it("standard template shows each line item's unit", () => {
    render(
      <PublicQuoteView
        quote={{
          ...baseQuote(),
          lineItems: [lineItem({ unit: "palle" })],
          organizationName: "Hansens Snedkeri",
          customerName: "Mette Nielsen",
          customerAddress: null,
        }}
      />
    );
    expect(screen.getByText(/palle/)).toBeInTheDocument();
  });

  it("minimal template omits each line item's unit", () => {
    const { container } = render(
      <PublicQuoteView
        quote={{
          ...baseQuote(),
          template: "minimal",
          lineItems: [lineItem({ unit: "palle" })],
          organizationName: "Hansens Snedkeri",
          customerName: "Mette Nielsen",
          customerAddress: null,
        }}
      />
    );
    expect(container.textContent).not.toContain("palle");
  });

  it("detailed template adds a subtotal row per section that standard does not", () => {
    const commonLineItems = [
      lineItem({ id: 1, description: "Fliser", sectionName: "Materialer", quantity: 1, sellPricePerUnit: 500 }),
      lineItem({ id: 2, description: "Lim", sectionName: "Materialer", quantity: 1, sellPricePerUnit: 100 }),
    ];

    const { container: standardContainer } = render(
      <PublicQuoteView
        quote={{
          ...baseQuote(),
          lineItems: commonLineItems,
          organizationName: "Hansens Snedkeri",
          customerName: "Mette Nielsen",
          customerAddress: null,
        }}
      />
    );
    expect(standardContainer.textContent).not.toContain("Subtotal (Materialer)");

    const { container: detailedContainer } = render(
      <PublicQuoteView
        quote={{
          ...baseQuote(),
          template: "detailed",
          lineItems: commonLineItems,
          organizationName: "Hansens Snedkeri",
          customerName: "Mette Nielsen",
          customerAddress: null,
        }}
      />
    );
    expect(detailedContainer.textContent).toContain("Subtotal (Materialer)");
  });
});
