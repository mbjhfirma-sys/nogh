import { Fragment } from "react";
import type { Quote, QuoteLineItem } from "@/lib/data/quotes";
import { computeQuoteTotals, groupLineItemsBySection } from "@/lib/quote-calculations";

const CURRENCY_FORMAT = new Intl.NumberFormat("da-DK", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const QUANTITY_FORMAT = new Intl.NumberFormat("da-DK", { maximumFractionDigits: 2 });

function formatKr(amount: number): string {
  return `${CURRENCY_FORMAT.format(amount)} kr.`;
}

export type PublicQuoteData = Quote & {
  lineItems: QuoteLineItem[];
  organizationName: string;
  customerName: string;
  customerAddress: string | null;
};

export function PublicQuoteView({ quote }: { quote: PublicQuoteData }) {
  const totals = computeQuoteTotals(quote.lineItems, quote.discountPercent);
  const hasDiscount = quote.discountPercent != null && quote.discountPercent !== 0;

  // Destructure only the sell-side fields a customer is allowed to see -
  // costPricePerUnit (and the cost/coverage fields on totals above) is
  // deliberately never read here, so it can't reach the component tree.
  // Same discipline as lib/quote-pdf.tsx's own renderQuotePdf, applied
  // independently here since this is a separate rendering path.
  const lineItems = quote.lineItems.map(
    ({ id, description, quantity, unit, sellPricePerUnit, sectionName, position }) => ({
      id,
      description,
      quantity,
      unit,
      sellPricePerUnit,
      lineSellTotal: quantity * sellPricePerUnit,
      sectionName,
      position,
    })
  );
  const groupedLineItems = groupLineItemsBySection(lineItems);
  const showUnit = quote.template !== "minimal";
  const showSectionSubtotals = quote.template === "detailed";

  return (
    <div className="space-y-6">
      <div>
        <p className="font-title-lg text-title-lg text-on-surface mb-4">{quote.organizationName}</p>
        <p className="font-label-md text-label-md text-on-surface-variant">
          Tilbud {quote.quoteNumber} &middot; version {quote.version}
        </p>
        <h1 className="font-headline-lg text-headline-lg text-on-surface">{quote.title}</h1>
      </div>

      <div>
        <p className="font-body-md text-body-md text-on-surface">{quote.customerName}</p>
        {quote.customerAddress && (
          <p className="font-body-md text-body-md text-on-surface-variant">{quote.customerAddress}</p>
        )}
      </div>

      <table className="w-full text-left">
        <thead>
          <tr className="border-b border-outline-variant">
            <th className="py-2 font-label-md text-label-md text-on-surface-variant">Beskrivelse</th>
            <th className="py-2 font-label-md text-label-md text-on-surface-variant text-right">Antal</th>
            <th className="py-2 font-label-md text-label-md text-on-surface-variant text-right">Stk. pris</th>
            <th className="py-2 font-label-md text-label-md text-on-surface-variant text-right">I alt</th>
          </tr>
        </thead>
        <tbody>
          {groupedLineItems.map((group) => (
            <Fragment key={group.sectionName ?? "__ungrouped__"}>
              {group.sectionName !== null && (
                <tr>
                  <td colSpan={4} className="pt-4 pb-1 font-label-md text-label-md text-on-surface-variant">
                    {group.sectionName}
                  </td>
                </tr>
              )}
              {group.items.map((item) => (
                <tr key={item.id} className="border-b border-outline-variant">
                  <td className="py-2 font-body-md text-body-md text-on-surface">{item.description}</td>
                  <td className="py-2 font-body-md text-body-md text-on-surface text-right">
                    {QUANTITY_FORMAT.format(item.quantity)} {showUnit ? item.unit ?? "" : ""}
                  </td>
                  <td className="py-2 font-body-md text-body-md text-on-surface text-right">
                    {formatKr(item.sellPricePerUnit)}
                  </td>
                  <td className="py-2 font-body-md text-body-md text-on-surface text-right">
                    {formatKr(item.lineSellTotal)}
                  </td>
                </tr>
              ))}
              {showSectionSubtotals && group.sectionName !== null && (
                <tr className="border-b border-outline-variant">
                  <td colSpan={3} className="py-2 font-label-md text-label-md text-on-surface-variant text-right">
                    Subtotal ({group.sectionName})
                  </td>
                  <td className="py-2 font-label-md text-label-md text-on-surface-variant text-right">
                    {formatKr(group.items.reduce((sum, item) => sum + item.lineSellTotal, 0))}
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>

      <div className="flex justify-end">
        <div className="w-64 space-y-1">
          <div className="flex justify-between font-body-md text-body-md text-on-surface">
            <span>Subtotal</span>
            <span>{formatKr(totals.sellTotal)}</span>
          </div>
          {hasDiscount && (
            <div className="flex justify-between font-body-md text-body-md text-on-surface">
              <span>Rabat ({quote.discountPercent}%)</span>
              <span>-{formatKr(totals.sellTotal - totals.discountedSellTotal)}</span>
            </div>
          )}
          <div className="flex justify-between font-body-md text-body-md text-on-surface">
            <span>Moms (25%)</span>
            <span>{formatKr(totals.vatAmount)}</span>
          </div>
          <div className="flex justify-between font-title-lg text-title-lg text-on-surface pt-1 border-t border-outline-variant">
            <span>Total inkl. moms</span>
            <span>{formatKr(totals.totalInclVat)}</span>
          </div>
        </div>
      </div>

      <a
        href={`/tilbud-svar/${quote.accessToken}/pdf`}
        className="inline-flex items-center gap-1 font-label-md text-label-md text-primary hover:underline"
      >
        Download som PDF
      </a>
    </div>
  );
}
