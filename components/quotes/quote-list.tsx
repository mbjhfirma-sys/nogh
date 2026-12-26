import Link from "next/link";
import { formatCopenhagenDayLabel } from "@/lib/time";
import { QuoteStatusBadge } from "./quote-status-badge";
import { Badge } from "@/components/ui/badge";
import type { Quote } from "@/lib/data/quotes";

export type QuoteListRow = {
  quote: Pick<Quote, "id" | "quoteNumber" | "version" | "title" | "status" | "sentAt">;
  customerName: string;
  // Discount- and VAT-inclusive - what the customer actually pays, matching
  // the bolded bottom-line figure on the quote PDF (lib/quote-pdf.tsx). Never
  // computeQuoteTotals's own bare `sellTotal`, which is pre-discount and would
  // overstate a discounted quote's value by the discount amount.
  totalInclVat: number;
  isOverdue: boolean;
};

const CURRENCY_FORMAT = new Intl.NumberFormat("da-DK", { maximumFractionDigits: 0 });

function formatKr(amount: number): string {
  return `${CURRENCY_FORMAT.format(amount)} kr.`;
}

export function QuoteList({ rows }: { rows: QuoteListRow[] }) {
  return (
    <div className="space-y-gutter">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-headline-lg text-headline-lg text-on-surface">Tilbud</h2>
          <p className="font-body-md text-body-md text-on-surface-variant mt-1">{rows.length} tilbud</p>
        </div>
        <Link
          href="/tilbud/ny"
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-body-md font-semibold text-on-primary shadow-sm transition-colors hover:bg-primary/90"
        >
          <span className="material-symbols-outlined text-[18px]">add</span>
          Nyt tilbud
        </Link>
      </div>

      {rows.length === 0 ? (
        <p className="font-body-md text-body-md text-on-surface-variant">Ingen tilbud endnu.</p>
      ) : (
        <div className="bg-surface-container-lowest border border-surface-variant rounded-2xl overflow-x-auto">
          <table className="w-full border-collapse min-w-[720px]">
            <thead>
              <tr className="bg-surface-container-low border-b border-surface-variant">
                <th className="text-left p-2.5 pl-4 font-label-md text-label-md text-on-surface-variant font-bold tracking-wide">
                  TILBUD
                </th>
                <th className="text-left p-2.5 font-label-md text-label-md text-on-surface-variant font-bold tracking-wide">
                  KUNDE
                </th>
                <th className="text-left p-2.5 font-label-md text-label-md text-on-surface-variant font-bold tracking-wide">
                  STATUS
                </th>
                <th className="text-left p-2.5 font-label-md text-label-md text-on-surface-variant font-bold tracking-wide">
                  BELØB (INKL. MOMS)
                </th>
                <th className="text-left p-2.5 pr-4 font-label-md text-label-md text-on-surface-variant font-bold tracking-wide">
                  SENDT
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ quote, customerName, totalInclVat, isOverdue }) => (
                <tr
                  key={quote.id}
                  className={`border-b border-surface-variant last:border-b-0 ${
                    isOverdue ? "border-error/60 bg-error-container/20" : ""
                  }`}
                >
                  <td className="p-0">
                    <Link
                      href={`/tilbud/${quote.id}`}
                      className="flex flex-col gap-0.5 p-2.5 pl-4 hover:bg-surface-container transition-colors"
                    >
                      <span className="font-body-md text-body-md text-on-surface font-semibold">
                        {quote.quoteNumber} · v{quote.version}
                      </span>
                      <span className="font-label-md text-label-md text-on-surface-variant">{quote.title}</span>
                    </Link>
                  </td>
                  <td className="p-2.5 font-body-md text-body-md text-on-surface-variant">{customerName}</td>
                  <td className="p-2.5">
                    <div className="flex items-center gap-2">
                      <QuoteStatusBadge status={quote.status} />
                      {isOverdue && <Badge variant="error">Opfølgning overskredet</Badge>}
                    </div>
                  </td>
                  <td className="p-2.5 font-body-md text-body-md text-on-surface-variant">{formatKr(totalInclVat)}</td>
                  <td className="p-2.5 pr-4 font-body-md text-body-md text-on-surface-variant">
                    {quote.sentAt ? formatCopenhagenDayLabel(quote.sentAt) : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
