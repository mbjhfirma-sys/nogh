import { computeQuoteTotals } from "@/lib/quote-calculations";
import type { Quote, QuoteLineItem } from "@/lib/data/quotes";
import type { QuoteListRow } from "@/components/quotes/quote-list";

// Pure - no database, same spirit as lib/quote-calculations.ts itself - so
// the discount-aware totals math this calls into can be tested without any
// DB setup. Kept out of page.tsx (which does the actual data fetching) so a
// future regression in this specific join/compute step fails a fast, direct
// test rather than only a page-level one.
export function buildQuoteListRows(
  quotes: Quote[],
  customerNameById: Map<number, string>,
  lineItemsByQuoteId: Map<number, QuoteLineItem[]>,
  overdueQuoteIds: number[]
): QuoteListRow[] {
  const overdueSet = new Set(overdueQuoteIds);
  return quotes.map((quote) => ({
    quote,
    customerName: customerNameById.get(quote.customerId) ?? "Ukendt kunde",
    totalInclVat: computeQuoteTotals(lineItemsByQuoteId.get(quote.id) ?? [], quote.discountPercent).totalInclVat,
    isOverdue: overdueSet.has(quote.id),
  }));
}
