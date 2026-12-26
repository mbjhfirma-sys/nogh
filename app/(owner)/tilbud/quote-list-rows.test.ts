import { describe, it, expect } from "vitest";
import { buildQuoteListRows } from "./quote-list-rows";
import type { Quote, QuoteLineItem } from "@/lib/data/quotes";

function makeQuote(overrides: Partial<Quote> = {}): Quote {
  return {
    id: 1,
    organizationId: 1,
    customerId: 10,
    customerAddressId: null,
    quoteNumber: "2026-0001",
    version: 1,
    title: "Nyt køkken",
    status: "draft",
    discountPercent: null,
    accessToken: null,
    sentAt: null,
    respondedAt: null,
    respondedByName: null,
    respondedByIp: null,
    rejectionReason: null,
    followUpAt: null,
    projectId: null,
    viewCount: 0,
    lastViewedAt: null,
    template: "standard",
    createdAt: new Date("2026-01-01T00:00:00"),
    updatedAt: new Date("2026-01-01T00:00:00"),
    ...overrides,
  };
}

function makeLineItem(overrides: Partial<QuoteLineItem> = {}): QuoteLineItem {
  return {
    id: 1,
    organizationId: 1,
    quoteId: 1,
    position: 0,
    description: "Arbejde",
    category: null,
    quantity: 1,
    unit: null,
    costPricePerUnit: 500,
    sellPricePerUnit: 1000,
    sectionName: null,
    needsPricing: false,
    catalogItemId: null,
    createdAt: new Date("2026-01-01T00:00:00"),
    ...overrides,
  };
}

describe("buildQuoteListRows", () => {
  it("uses the discount- and VAT-inclusive total, not the raw pre-discount sell total", () => {
    const quote = makeQuote({ id: 1, discountPercent: 10 });
    const lineItems = [makeLineItem({ quoteId: 1, quantity: 1, sellPricePerUnit: 1000, costPricePerUnit: 500 })];

    const rows = buildQuoteListRows([quote], new Map([[10, "Hansen Tømrer ApS"]]), new Map([[1, lineItems]]), []);

    // sellTotal = 1000; 10% discount -> discountedSellTotal = 900;
    // 25% moms on 900 = 225; totalInclVat = 1125. The pre-discount sellTotal
    // (1000) or totalInclVat-without-discount (1250) would both be wrong here.
    expect(rows[0].totalInclVat).toBe(1125);
  });

  it("resolves the customer name from the id->name map, falling back when unknown", () => {
    const quote = makeQuote({ id: 1, customerId: 10 });
    const rowsKnown = buildQuoteListRows([quote], new Map([[10, "Hansen Tømrer ApS"]]), new Map([[1, []]]), []);
    expect(rowsKnown[0].customerName).toBe("Hansen Tømrer ApS");

    const rowsUnknown = buildQuoteListRows([quote], new Map(), new Map([[1, []]]), []);
    expect(rowsUnknown[0].customerName).toBe("Ukendt kunde");
  });

  it("treats a quote with no line items as a zero total", () => {
    const quote = makeQuote({ id: 1 });
    const rows = buildQuoteListRows([quote], new Map([[10, "Hansen Tømrer ApS"]]), new Map(), []);
    expect(rows[0].totalInclVat).toBe(0);
  });

  it("marks a row isOverdue when its quote id is in the overdue set, and false otherwise", () => {
    const quoteA = makeQuote({ id: 1 });
    const quoteB = makeQuote({ id: 2 });
    const lineItemsByQuoteId = new Map([
      [1, []],
      [2, []],
    ]);

    const rows = buildQuoteListRows([quoteA, quoteB], new Map([[10, "Hansen Tømrer ApS"]]), lineItemsByQuoteId, [2]);

    expect(rows[0].isOverdue).toBe(false);
    expect(rows[1].isOverdue).toBe(true);
  });
});
