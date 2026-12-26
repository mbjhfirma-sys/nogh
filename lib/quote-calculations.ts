// Pure quote math. No database, no React. This is the single place quote totals
// are computed: lib/data/quotes.ts, the quote PDF, the owner UI and the public
// accept page all render from these functions rather than recomputing inline.

export type QuoteLineItemInput = {
  quantity: number;
  costPricePerUnit: number;
  sellPricePerUnit: number;
};

export type QuoteTotals = {
  costTotal: number;
  sellTotal: number;
  discountedSellTotal: number;
  coverageAmount: number;
  coveragePercent: number;
  vatAmount: number;
  totalInclVat: number;
};

const DANISH_VAT_RATE = 0.25;

export function computeLineTotals(item: QuoteLineItemInput): {
  costTotal: number;
  sellTotal: number;
} {
  return {
    costTotal: item.quantity * item.costPricePerUnit,
    sellTotal: item.quantity * item.sellPricePerUnit,
  };
}

export function computeQuoteTotals(
  lineItems: QuoteLineItemInput[],
  discountPercent: number | null,
): QuoteTotals {
  let costTotal = 0;
  let sellTotal = 0;
  for (const item of lineItems) {
    const line = computeLineTotals(item);
    costTotal += line.costTotal;
    sellTotal += line.sellTotal;
  }

  // Subtract the discount as an amount (not sellTotal * (1 - pct/100)) so that
  // whole-krone totals stay exact in floating point.
  const discountAmount =
    discountPercent === null ? 0 : (sellTotal * discountPercent) / 100;
  const discountedSellTotal = sellTotal - discountAmount;

  const coverageAmount = discountedSellTotal - costTotal;
  const coveragePercent =
    discountedSellTotal === 0 ? 0 : (coverageAmount / discountedSellTotal) * 100;

  const vatAmount = discountedSellTotal * DANISH_VAT_RATE;
  const totalInclVat = discountedSellTotal + vatAmount;

  return {
    costTotal,
    sellTotal,
    discountedSellTotal,
    coverageAmount,
    coveragePercent,
    vatAmount,
    totalInclVat,
  };
}

/**
 * Groups line items by sectionName, each group's items kept in their
 * existing position order, groups ordered by the position of their first
 * item. A quote with no sectionName on any line (every quote created before
 * this concept existed) produces exactly one group with sectionName: null -
 * identical, in iteration terms, to today's flat list.
 */
export function groupLineItemsBySection<T extends { sectionName: string | null; position: number }>(
  items: T[],
): { sectionName: string | null; items: T[] }[] {
  const order: (string | null)[] = [];
  const groups = new Map<string | null, T[]>();

  for (const item of items) {
    if (!groups.has(item.sectionName)) {
      order.push(item.sectionName);
      groups.set(item.sectionName, []);
    }
    groups.get(item.sectionName)!.push(item);
  }

  return order.map((sectionName) => ({ sectionName, items: groups.get(sectionName)! }));
}
