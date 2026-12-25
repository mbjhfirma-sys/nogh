import { notFound } from "next/navigation";
import Link from "next/link";
import { requireOwnerSession } from "@/lib/data/session";
import { getQuoteDetail } from "@/lib/data/quotes";
import { listCustomers } from "@/lib/data/customers";
import { QuoteEditor } from "@/components/quotes/quote-editor";
import { QuoteStatusBadge } from "@/components/quotes/quote-status-badge";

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

  return (
    <div className="space-y-section-gap">
      <div>
        <Link
          href="/tilbud"
          className="font-label-md text-label-md text-on-surface-variant hover:text-primary inline-flex items-center gap-1 mb-1"
        >
          <span className="material-symbols-outlined text-[16px]">arrow_back</span>
          Tilbud
        </Link>
        <div className="flex items-center gap-3">
          <h2 className="font-headline-lg text-headline-lg text-on-surface">
            {quote.quoteNumber} · v{quote.version}
          </h2>
          <QuoteStatusBadge status={quote.status} />
        </div>
      </div>

      <QuoteEditor customers={customers} quote={quote} />
    </div>
  );
}
