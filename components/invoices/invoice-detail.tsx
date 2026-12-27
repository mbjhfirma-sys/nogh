"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { QuoteViewCountBadge } from "@/components/quotes/quote-view-count-badge";
import { computeQuoteTotals } from "@/lib/quote-calculations";
import { copenhagenDateString } from "@/lib/time";
import {
  sendInvoiceAction,
  markInvoicePaidAction,
  voidInvoiceAction,
  sendInvoiceReminderAction,
} from "@/app/(owner)/fakturaer/actions";
import { InvoiceStatusBadge } from "./invoice-list";
import type { Invoice, InvoiceLineItem } from "@/lib/data/invoices";

type InvoiceWithLines = Invoice & { lineItems: InvoiceLineItem[] };

const CURRENCY_FORMAT = new Intl.NumberFormat("da-DK", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const QUANTITY_FORMAT = new Intl.NumberFormat("da-DK", { maximumFractionDigits: 2 });

function formatKr(amount: number): string {
  return `${CURRENCY_FORMAT.format(amount)} kr.`;
}

function formatDate(dateString: string | null): string {
  if (!dateString) return "—";
  return new Intl.DateTimeFormat("da-DK", { dateStyle: "medium", timeZone: "Europe/Copenhagen" }).format(
    new Date(`${dateString}T00:00:00`)
  );
}

type ActiveAction = "send" | "paid" | "void" | "reminder" | null;

export function InvoiceDetail({
  invoice,
  customerName,
  customerEmail,
}: {
  invoice: InvoiceWithLines;
  customerName: string;
  customerEmail: string | null;
}) {
  const router = useRouter();
  const { showToast } = useToast();
  const [activeAction, setActiveAction] = useState<ActiveAction>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const totals = computeQuoteTotals(invoice.lineItems, null);

  function closeDialog() {
    setActiveAction(null);
    setError(null);
  }

  async function handleConfirm() {
    if (!activeAction) return;
    setPending(true);
    setError(null);

    const result =
      activeAction === "send"
        ? await sendInvoiceAction(invoice.id)
        : activeAction === "paid"
          ? await markInvoicePaidAction(invoice.id)
          : activeAction === "void"
            ? await voidInvoiceAction(invoice.id)
            : await sendInvoiceReminderAction(invoice.id);

    setPending(false);
    if (result.error) {
      setError(result.error);
      showToast(result.error, "error");
      return;
    }

    const successMessage = {
      send: "Faktura sendt",
      paid: "Faktura markeret som betalt",
      void: "Faktura annulleret",
      reminder: "Påmindelse sendt",
    }[activeAction];
    showToast(successMessage);
    setActiveAction(null);
    router.refresh();
  }

  const canSend = invoice.status === "draft";
  const canMarkPaid = invoice.status === "sent" || invoice.status === "overdue";
  // Mirrors invoice-list-rows.ts's isPastDue: sendInvoiceReminder itself now
  // refuses a not-yet-due invoice (see lib/data/invoices.ts), so this just
  // keeps the button from rendering and erroring on click rather than not
  // rendering at all.
  const isPastDue = invoice.dueAt !== null && invoice.dueAt < copenhagenDateString(new Date());
  const canRemind = (invoice.status === "sent" || invoice.status === "overdue") && isPastDue;
  const canVoid = invoice.status !== "void";

  return (
    <div className="space-y-section-gap">
      <div>
        <Link
          href="/fakturaer"
          className="font-label-md text-label-md text-on-surface-variant hover:text-primary inline-flex items-center gap-1 mb-1"
        >
          <span className="material-symbols-outlined text-[16px]">arrow_back</span>
          Fakturaer
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h2 className="font-headline-lg text-headline-lg text-on-surface">{invoice.invoiceNumber}</h2>
            <InvoiceStatusBadge status={invoice.status} />
            <QuoteViewCountBadge viewCount={invoice.viewCount} lastViewedAt={invoice.lastViewedAt} />
          </div>
          <div className="flex flex-wrap items-start gap-2">
            <a
              href={`/fakturaer/${invoice.id}/pdf`}
              className="px-4 py-2 rounded-lg font-title-lg text-title-lg transition-colors shadow-sm bg-surface border border-outline-variant text-on-surface-variant hover:bg-surface-container"
            >
              Download PDF
            </a>
            {canSend && <Button onClick={() => setActiveAction("send")}>Send faktura</Button>}
            {canRemind && <Button onClick={() => setActiveAction("reminder")}>Send påmindelse</Button>}
            {canMarkPaid && (
              <Button variant="secondary" onClick={() => setActiveAction("paid")}>
                Markér som betalt
              </Button>
            )}
            {canVoid && (
              <Button variant="danger" onClick={() => setActiveAction("void")}>
                Annullér
              </Button>
            )}
          </div>
        </div>
      </div>

      <div className="bg-surface-container-lowest border border-surface-variant rounded-2xl p-container-padding grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div>
          <p className="font-label-md text-label-md text-on-surface-variant">Kunde</p>
          <p className="font-body-md text-body-md text-on-surface">{customerName}</p>
        </div>
        <div>
          <p className="font-label-md text-label-md text-on-surface-variant">Udstedt</p>
          <p className="font-body-md text-body-md text-on-surface">{formatDate(invoice.issuedAt)}</p>
        </div>
        <div>
          <p className="font-label-md text-label-md text-on-surface-variant">Forfalder</p>
          <p className="font-body-md text-body-md text-on-surface">{formatDate(invoice.dueAt)}</p>
        </div>
        <div>
          <p className="font-label-md text-label-md text-on-surface-variant">Betalt</p>
          <p className="font-body-md text-body-md text-on-surface">
            {invoice.paidAt
              ? new Intl.DateTimeFormat("da-DK", { dateStyle: "medium", timeZone: "Europe/Copenhagen" }).format(
                  invoice.paidAt
                )
              : "—"}
          </p>
        </div>
        {invoice.reminderCount > 0 && (
          <div>
            <p className="font-label-md text-label-md text-on-surface-variant">Påmindelser sendt</p>
            <p className="font-body-md text-body-md text-on-surface">{invoice.reminderCount}</p>
          </div>
        )}
      </div>

      <div className="bg-surface-container-lowest border border-surface-variant rounded-2xl overflow-x-auto">
        <table className="w-full border-collapse min-w-[560px]">
          <thead>
            <tr className="bg-surface-container-low border-b border-surface-variant">
              <th className="text-left p-2.5 pl-4 font-label-md text-label-md text-on-surface-variant font-bold tracking-wide">
                BESKRIVELSE
              </th>
              <th className="text-right p-2.5 font-label-md text-label-md text-on-surface-variant font-bold tracking-wide">
                ANTAL
              </th>
              <th className="text-right p-2.5 font-label-md text-label-md text-on-surface-variant font-bold tracking-wide">
                STK. PRIS
              </th>
              <th className="text-right p-2.5 pr-4 font-label-md text-label-md text-on-surface-variant font-bold tracking-wide">
                TOTAL
              </th>
            </tr>
          </thead>
          <tbody>
            {invoice.lineItems.length === 0 ? (
              <tr>
                <td colSpan={4} className="p-4 text-center font-body-md text-body-md text-on-surface-variant">
                  Ingen linjer endnu.
                </td>
              </tr>
            ) : (
              invoice.lineItems.map((item) => (
                <tr key={item.id} className="border-b border-surface-variant last:border-b-0">
                  <td className="p-2.5 pl-4 font-body-md text-body-md text-on-surface">{item.description}</td>
                  <td className="p-2.5 text-right font-body-md text-body-md text-on-surface-variant">
                    {QUANTITY_FORMAT.format(item.quantity)}
                  </td>
                  <td className="p-2.5 text-right font-body-md text-body-md text-on-surface-variant">
                    {formatKr(item.sellPricePerUnit)}
                  </td>
                  <td className="p-2.5 pr-4 text-right font-body-md text-body-md text-on-surface-variant">
                    {formatKr(item.quantity * item.sellPricePerUnit)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
        <div className="flex justify-end p-container-padding">
          <div className="w-64 space-y-1">
            <div className="flex justify-between font-body-md text-body-md text-on-surface-variant">
              <span>Subtotal</span>
              <span>{formatKr(totals.sellTotal)}</span>
            </div>
            <div className="flex justify-between font-body-md text-body-md text-on-surface-variant">
              <span>Moms (25%)</span>
              <span>{formatKr(totals.vatAmount)}</span>
            </div>
            <div className="flex justify-between font-title-lg text-title-lg text-on-surface font-bold border-t border-surface-variant pt-1 mt-1">
              <span>Total</span>
              <span>{formatKr(totals.totalInclVat)}</span>
            </div>
          </div>
        </div>
      </div>

      {activeAction && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-surface-container-lowest rounded-xl p-container-padding w-full max-w-md space-y-4">
            <h3 className="font-headline-md text-headline-md text-on-surface">
              {
                {
                  send: "Send faktura",
                  paid: "Markér som betalt?",
                  void: "Annullér faktura?",
                  reminder: "Send påmindelse?",
                }[activeAction]
              }
            </h3>

            {activeAction === "send" && (
              <div className="space-y-2">
                <p className="font-body-md text-body-md text-on-surface">
                  <span className="text-on-surface-variant">Kunde: </span>
                  {customerName}
                </p>
                <p className="font-body-md text-body-md text-on-surface">
                  <span className="text-on-surface-variant">E-mail: </span>
                  {customerEmail ?? "Ingen e-mailadresse"}
                </p>
                <p className="font-body-md text-body-md text-on-surface">
                  <span className="text-on-surface-variant">Total (inkl. moms): </span>
                  {formatKr(totals.totalInclVat)}
                </p>
                {!customerEmail && (
                  <p className="font-body-md text-body-md text-error">
                    Kunden har ingen e-mailadresse registreret direkte. Har kunden en primær kontaktperson med en
                    e-mailadresse, bruges den i stedet.
                  </p>
                )}
              </div>
            )}
            {activeAction === "paid" && (
              <p className="font-body-md text-body-md text-on-surface-variant">
                Fakturaen markeres som betalt. Dette er en manuel registrering - der gennemføres ingen betaling.
              </p>
            )}
            {activeAction === "void" && (
              <p className="font-body-md text-body-md text-on-surface-variant">
                Fakturaen annulleres og kan ikke genåbnes. Ret en fejl ved at oprette en ny faktura i stedet.
              </p>
            )}
            {activeAction === "reminder" && (
              <p className="font-body-md text-body-md text-on-surface-variant">
                Der sendes en påmindelse til kunden om, at fakturaen forfaldt {formatDate(invoice.dueAt)}.
              </p>
            )}

            {error && <p className="font-body-md text-body-md text-error">{error}</p>}

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={closeDialog} disabled={pending}>
                Annuller
              </Button>
              <Button
                type="button"
                variant={activeAction === "void" ? "danger" : "primary"}
                onClick={handleConfirm}
                disabled={pending}
              >
                {pending ? "Sender…" : "Bekræft"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
