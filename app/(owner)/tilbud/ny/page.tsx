import Link from "next/link";
import { requireOwnerSession } from "@/lib/data/session";
import { listCustomers } from "@/lib/data/customers";
import { isAiDraftingConfigured } from "@/lib/ai/quote-draft";
import { QuoteEditor } from "@/components/quotes/quote-editor";

export default async function NewQuotePage() {
  const session = await requireOwnerSession();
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
        <h2 className="font-headline-lg text-headline-lg text-on-surface">Nyt tilbud</h2>
      </div>

      <QuoteEditor customers={customers} aiDraftingConfigured={isAiDraftingConfigured()} />
    </div>
  );
}
