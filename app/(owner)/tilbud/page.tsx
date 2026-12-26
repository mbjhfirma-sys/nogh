import { requireOwnerSession } from "@/lib/data/session";
import { listQuotes, getQuoteDetail, getOverdueQuoteFollowUps } from "@/lib/data/quotes";
import { listCustomers } from "@/lib/data/customers";
import { QuoteList } from "@/components/quotes/quote-list";
import { buildQuoteListRows } from "./quote-list-rows";

export default async function TilbudPage() {
  const session = await requireOwnerSession();
  const [quotes, customers, overdue] = await Promise.all([
    listQuotes(session),
    listCustomers(session),
    getOverdueQuoteFollowUps(session),
  ]);

  // listQuotes doesn't join line items (it's a plain list query), so each
  // row's total needs its own getQuoteDetail call to get the line items
  // computeQuoteTotals needs - an N+1 fetch, but every quote list this tool
  // manages is small (one carpentry firm's own quotes), and this stays
  // within existing lib/data functions rather than adding a new one.
  const lineItemsByQuoteId = new Map(
    await Promise.all(
      quotes.map(async (quote) => [quote.id, (await getQuoteDetail(session, quote.id)).lineItems] as const)
    )
  );
  const customerNameById = new Map(customers.map((customer) => [customer.id, customer.name]));

  const rows = buildQuoteListRows(
    quotes,
    customerNameById,
    lineItemsByQuoteId,
    overdue.map((quote) => quote.id)
  );

  return <QuoteList rows={rows} />;
}
