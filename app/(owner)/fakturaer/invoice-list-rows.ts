import { computeQuoteTotals } from "@/lib/quote-calculations";
import { copenhagenDateString } from "@/lib/time";
import type { Invoice, InvoiceLineItem } from "@/lib/data/invoices";
import type { InvoiceListRow } from "@/components/invoices/invoice-list";

// Plain string subtraction on already-resolved "YYYY-MM-DD" date strings
// (dueAt and today), not millisecond arithmetic on Date instants - same
// DST-safety convention as lib/calendar-week.ts's addDays.
function daysBetween(from: string, to: string): number {
  const fromMs = new Date(`${from}T00:00:00Z`).getTime();
  const toMs = new Date(`${to}T00:00:00Z`).getTime();
  return Math.round((toMs - fromMs) / 86400000);
}

// Pure - no database, same spirit as app/(owner)/tilbud/quote-list-rows.ts's
// own buildQuoteListRows. daysOverdue is computed from dueAt vs. today rather
// than trusting the stored "overdue" status literally, since that status only
// flips once a reminder has actually been sent (see
// lib/data/invoices.ts's sendInvoiceReminder) - a "sent" invoice can already
// be past its due date with no reminder fired yet.
export function buildInvoiceListRows(
  invoices: Invoice[],
  customerNameById: Map<number, string>,
  lineItemsByInvoiceId: Map<number, InvoiceLineItem[]>,
  today: string = copenhagenDateString(new Date())
): InvoiceListRow[] {
  return invoices.map((invoice) => {
    const totalInclVat = computeQuoteTotals(lineItemsByInvoiceId.get(invoice.id) ?? [], null).totalInclVat;

    const isPastDue =
      invoice.status !== "paid" && invoice.status !== "void" && invoice.dueAt !== null && invoice.dueAt < today;

    return {
      invoice,
      customerName: customerNameById.get(invoice.customerId) ?? "Ukendt kunde",
      totalInclVat,
      daysOverdue: isPastDue ? daysBetween(invoice.dueAt!, today) : null,
    };
  });
}
