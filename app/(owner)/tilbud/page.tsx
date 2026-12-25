import { requireOwnerSession } from "@/lib/data/session";
import { listQuotes, getQuoteDetail } from "@/lib/data/quotes";
import { listCustomers } from "@/lib/data/customers";
import { computeQuoteTotals } from "@/lib/quote-calculations";
import { QuoteList, type QuoteListRow } from "@/components/quotes/quote-list";

export default async function TilbudPage() {
  const session = await requireOwnerSession();
  const [quotes, customers] = await Promise.all([listQuotes(session), listCustomers(session)]);

  // listQuotes doesn't join line items (it's a plain list query), so each
  // row's sell total needs its own getQuoteDetail call to get the line items
  // computeQuoteTotals needs - an N+1 fetch, but every quote list this tool
  // manages is small (one carpentry firm's own quotes), and this stays
  // within existing lib/data functions rather than adding a new one.
  const lineItemsByQuoteId = new Map(
    await Promise.all(
      quotes.map(async (quote) => [quote.id, (await getQuoteDetail(session, quote.id)).lineItems] as const)
    )
  );
  const customerNameById = new Map(customers.map((customer) => [customer.id, customer.name]));

  const rows: QuoteListRow[] = quotes.map((quote) => ({
    quote,
    customerName: customerNameById.get(quote.customerId) ?? "Ukendt kunde",
    sellTotal: computeQuoteTotals(lineItemsByQuoteId.get(quote.id) ?? [], quote.discountPercent).sellTotal,
  }));

  return <QuoteList rows={rows} />;
}
