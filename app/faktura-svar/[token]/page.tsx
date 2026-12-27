import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getInvoiceByToken, recordInvoiceView, type Invoice } from "@/lib/data/invoices";
import { computeQuoteTotals } from "@/lib/quote-calculations";
import { Badge } from "@/components/ui/badge";

const DATE_FORMAT = new Intl.DateTimeFormat("da-DK", { dateStyle: "long", timeZone: "Europe/Copenhagen" });
const CURRENCY_FORMAT = new Intl.NumberFormat("da-DK", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const QUANTITY_FORMAT = new Intl.NumberFormat("da-DK", { maximumFractionDigits: 2 });

function formatKr(amount: number): string {
  return `${CURRENCY_FORMAT.format(amount)} kr.`;
}

function formatDate(dateString: string | null): string {
  if (!dateString) return "-";
  return DATE_FORMAT.format(new Date(`${dateString}T00:00:00`));
}

// Shared by generateMetadata and the page, so one request looks the invoice up once.
const loadInvoice = cache(getInvoiceByToken);

// This route sits outside both route groups, so without its own metadata it
// would inherit the root layout's, which names one specific tenant.
export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params;
  // A failed lookup is the page's own to report, not the title's.
  const invoice = await loadInvoice(token).catch(() => null);
  if (!invoice) return { title: "Faktura", description: "Faktura" };
  return {
    title: `Faktura fra ${invoice.organizationName}`,
    description: `Faktura ${invoice.invoiceNumber}`,
  };
}

// Genuinely public: no auth()/session call anywhere in this page's call
// chain. getInvoiceByToken (lib/data/invoices.ts) takes no AppSession at
// all - the opaque token in the URL is the sole authorization boundary.
// Unlike the quote equivalent, there is no accept/reject action here at
// all: the owner marks an invoice paid manually from the owner-only
// dashboard, never the customer, so this page is read-only.
export default async function PublicInvoicePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const invoice = await loadInvoice(token);
  if (!invoice) notFound();
  await recordInvoiceView(token);

  // Never costPricePerUnit - same customer-facing discipline as
  // lib/invoice-pdf.tsx's own renderInvoicePdf.
  const totals = computeQuoteTotals(invoice.lineItems, null);

  return (
    <div className="min-h-screen bg-surface">
      <div className="max-w-3xl mx-auto px-container-padding py-12 space-y-8">
        <div>
          <p className="font-title-lg text-title-lg text-on-surface mb-1">{invoice.organizationName}</p>
          <div className="flex items-center gap-3 mb-4">
            <p className="font-label-md text-label-md text-on-surface-variant">Faktura {invoice.invoiceNumber}</p>
            <StatusBadge status={invoice.status} />
          </div>
          <p className="font-body-md text-body-md text-on-surface">{invoice.customerName}</p>
        </div>

        <div className="flex gap-8">
          <div>
            <p className="font-label-md text-label-md text-on-surface-variant">Udstedt</p>
            <p className="font-body-md text-body-md text-on-surface">{formatDate(invoice.issuedAt)}</p>
          </div>
          <div>
            <p className="font-label-md text-label-md text-on-surface-variant">Forfalder</p>
            <p className="font-body-md text-body-md text-on-surface">{formatDate(invoice.dueAt)}</p>
          </div>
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
            {invoice.lineItems.map((item) => (
              <tr key={item.id} className="border-b border-outline-variant">
                <td className="py-2 font-body-md text-body-md text-on-surface">{item.description}</td>
                <td className="py-2 font-body-md text-body-md text-on-surface text-right">
                  {QUANTITY_FORMAT.format(item.quantity)}
                </td>
                <td className="py-2 font-body-md text-body-md text-on-surface text-right">
                  {formatKr(item.sellPricePerUnit)}
                </td>
                <td className="py-2 font-body-md text-body-md text-on-surface text-right">
                  {formatKr(item.quantity * item.sellPricePerUnit)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="flex justify-end">
          <div className="w-64 space-y-1">
            <div className="flex justify-between font-body-md text-body-md text-on-surface">
              <span>Subtotal</span>
              <span>{formatKr(totals.sellTotal)}</span>
            </div>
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
      </div>
    </div>
  );
}

// No "rejected"-equivalent: void/draft can't actually reach this page
// (accessToken is only ever minted by sendInvoice), but the status column's
// full enum still has to type-check here.
function StatusBadge({ status }: { status: Invoice["status"] }) {
  if (status === "paid") return <Badge variant="success">Betalt</Badge>;
  if (status === "overdue") return <Badge variant="error">Forfalden</Badge>;
  if (status === "void") return <Badge variant="neutral">Annulleret</Badge>;
  return <Badge variant="neutral">Sendt</Badge>;
}
