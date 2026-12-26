import { notFound } from "next/navigation";
import Link from "next/link";
import { requireOwnerSession } from "@/lib/data/session";
import { getQuoteDetail } from "@/lib/data/quotes";
import { listCustomers } from "@/lib/data/customers";
import { computeQuoteTotals } from "@/lib/quote-calculations";
import { isAiDraftingConfigured } from "@/lib/ai/quote-draft";
import { QuoteEditor } from "@/components/quotes/quote-editor";
import { QuoteStatusBadge } from "@/components/quotes/quote-status-badge";
import { QuoteViewCountBadge } from "@/components/quotes/quote-view-count-badge";
import { SendQuoteDialog } from "@/components/quotes/send-quote-dialog";
import { DuplicateQuoteDialog } from "@/components/quotes/duplicate-quote-dialog";
import { QuoteVersionHistory } from "@/components/quotes/quote-version-history";
import { QuoteResponsePanel } from "@/components/quotes/quote-response-panel";
import { QuoteUnsavedChangesProvider } from "@/components/quotes/quote-unsaved-changes";

export default async function QuoteDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const quoteId = Number(id);
  if (!Number.isInteger(quoteId)) notFound();

  const session = await requireOwnerSession();
  let quote;
  try {
    quote = await getQuoteDetail(session, quoteId);
  } catch {
    notFound();
  }

  const customers = await listCustomers(session);
  const customer = customers.find((c) => c.id === quote.customerId);
  const totals = computeQuoteTotals(quote.lineItems, quote.discountPercent);

  return (
    <QuoteUnsavedChangesProvider>
      <div className="space-y-section-gap">
        <div>
          <Link
            href="/tilbud"
            className="font-label-md text-label-md text-on-surface-variant hover:text-primary inline-flex items-center gap-1 mb-1"
          >
            <span className="material-symbols-outlined text-[16px]">arrow_back</span>
            Tilbud
          </Link>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <h2 className="font-headline-lg text-headline-lg text-on-surface">
                {quote.quoteNumber} · v{quote.version}
              </h2>
              <QuoteStatusBadge status={quote.status} />
              <QuoteViewCountBadge viewCount={quote.viewCount} lastViewedAt={quote.lastViewedAt} />
            </div>
            <div className="flex flex-wrap items-start gap-2">
              <a
                href={`/tilbud/${quote.id}/pdf`}
                className="px-4 py-2 rounded-lg font-title-lg text-title-lg transition-colors shadow-sm bg-surface border border-outline-variant text-on-surface-variant hover:bg-surface-container"
              >
                Download PDF
              </a>
              {/* Duplicating is offered regardless of status - it substitutes for a
                  template, same as lib/data/quotes.ts's own duplicateQuote comment
                  describes, so it's just as useful from a draft as from a sent/
                  accepted/rejected quote. */}
              <DuplicateQuoteDialog quoteId={quote.id} customers={customers} />
              <SendQuoteDialog
                quoteId={quote.id}
                status={quote.status}
                template={quote.template}
                customerName={customer?.name ?? ""}
                customerEmail={customer?.email ?? null}
                lineItemCount={quote.lineItems.length}
                totalInclVat={totals.totalInclVat}
              />
            </div>
          </div>
        </div>

        <QuoteResponsePanel quote={quote} />

        <QuoteEditor customers={customers} quote={quote} aiDraftingConfigured={isAiDraftingConfigured()} />

        <QuoteVersionHistory quoteNumber={quote.quoteNumber} currentQuoteId={quote.id} />
      </div>
    </QuoteUnsavedChangesProvider>
  );
}
