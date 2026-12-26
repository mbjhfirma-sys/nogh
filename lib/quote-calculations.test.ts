import { describe, expect, it } from "vitest";
import {
  computeLineTotals,
  computeQuoteTotals,
  groupLineItemsBySection,
  type QuoteLineItemInput,
} from "./quote-calculations";

// Review Focus worked example (verbatim from the spec).
const workedExample: QuoteLineItemInput[] = [
  { quantity: 120, costPricePerUnit: 300, sellPricePerUnit: 550 },
  { quantity: 1, costPricePerUnit: 40000, sellPricePerUnit: 52000 },
  { quantity: 1, costPricePerUnit: 8000, sellPricePerUnit: 10000 },
  { quantity: 1, costPricePerUnit: 2000, sellPricePerUnit: 3000 },
];

describe("computeLineTotals", () => {
  it("multiplies quantity by cost and sell price per unit", () => {
    expect(
      computeLineTotals({ quantity: 120, costPricePerUnit: 300, sellPricePerUnit: 550 }),
    ).toEqual({ costTotal: 36000, sellTotal: 66000 });
  });
});

describe("computeQuoteTotals", () => {
  it("computes the worked example with no discount", () => {
    const totals = computeQuoteTotals(workedExample, null);

    expect(totals.costTotal).toBe(86000);
    expect(totals.sellTotal).toBe(131000);
    expect(totals.discountedSellTotal).toBe(131000);
    expect(totals.coverageAmount).toBe(45000);
    expect(totals.coveragePercent).toBeCloseTo(34.35, 2);
    expect(totals.vatAmount).toBe(32750);
    expect(totals.totalInclVat).toBe(163750);
  });

  it("computes VAT and coverage on the discounted total, not the pre-discount one", () => {
    const totals = computeQuoteTotals(workedExample, 10);

    expect(totals.sellTotal).toBe(131000);
    expect(totals.discountedSellTotal).toBe(117900);
    expect(totals.costTotal).toBe(86000);
    expect(totals.coverageAmount).toBe(31900);
    expect(totals.coveragePercent).toBeCloseTo((31900 / 117900) * 100, 10);
    expect(totals.vatAmount).toBe(29475);
    expect(totals.totalInclVat).toBe(147375);
  });

  it("returns zero coveragePercent (not NaN) when there are no line items", () => {
    const totals = computeQuoteTotals([], null);

    expect(totals.costTotal).toBe(0);
    expect(totals.sellTotal).toBe(0);
    expect(totals.discountedSellTotal).toBe(0);
    expect(totals.coverageAmount).toBe(0);
    expect(totals.coveragePercent).toBe(0);
    expect(Number.isNaN(totals.coveragePercent)).toBe(false);
    expect(totals.vatAmount).toBe(0);
    expect(totals.totalInclVat).toBe(0);
  });

  it("allows negative coverage when sell price is below cost price, without throwing", () => {
    const totals = computeQuoteTotals(
      [{ quantity: 2, costPricePerUnit: 1000, sellPricePerUnit: 800 }],
      null,
    );

    expect(totals.costTotal).toBe(2000);
    expect(totals.sellTotal).toBe(1600);
    expect(totals.coverageAmount).toBe(-400);
    expect(totals.coveragePercent).toBeCloseTo(-25, 10);
    expect(totals.vatAmount).toBe(400);
    expect(totals.totalInclVat).toBe(2000);
  });
});

describe("groupLineItemsBySection", () => {
  it("groups items by sectionName, preserving position order within and across groups", () => {
    const items = [
      { position: 0, sectionName: "Materialer" as string | null },
      { position: 1, sectionName: null },
      { position: 2, sectionName: "Materialer" },
    ];
    expect(groupLineItemsBySection(items)).toEqual([
      { sectionName: "Materialer", items: [items[0], items[2]] },
      { sectionName: null, items: [items[1]] },
    ]);
  });

  it("a quote with no sectionName on any line produces one ungrouped group", () => {
    const items = [
      { position: 0, sectionName: null as string | null },
      { position: 1, sectionName: null },
    ];
    expect(groupLineItemsBySection(items)).toEqual([{ sectionName: null, items }]);
  });

  it("returns an empty array for no items", () => {
    expect(groupLineItemsBySection([])).toEqual([]);
  });
});
