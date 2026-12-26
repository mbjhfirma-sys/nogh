"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { sendQuoteAction, sendQuoteFollowUpAction } from "@/app/(owner)/tilbud/actions";
import { useHasUnsavedQuoteChanges } from "./quote-unsaved-changes";
import type { Quote } from "@/lib/data/quotes";

const CURRENCY_FORMAT = new Intl.NumberFormat("da-DK", { maximumFractionDigits: 0 });

function formatKr(amount: number): string {
  return `${CURRENCY_FORMAT.format(Math.round(amount))} kr.`;
}

export function SendQuoteDialog({
  quoteId,
  status,
  customerName,
  customerEmail,
  lineItemCount,
  totalInclVat,
}: {
  quoteId: number;
  status: Quote["status"];
  customerName: string;
  /** Only checks customers.email - resolveQuoteRecipientEmail also falls back
   * to the customer's primary contact's email server-side, which this prop
   * can't see. So a null here is shown as an informational warning only,
   * never used to disable the confirm button - the server's own check (via
   * sendQuote/sendQuoteFollowUp throwing, surfaced through the existing
   * result.error/showToast path below) is the real, authoritative gate. */
  customerEmail: string | null;
  lineItemCount: number;
  totalInclVat: number;
}) {
  const router = useRouter();
  const { showToast } = useToast();
  const hasUnsavedChanges = useHasUnsavedQuoteChanges();
  const [open, setOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A responded quote (accepted/rejected) has no send path at all - sendQuote
  // itself throws for these, and sendQuoteFollowUp only ever applies to "sent".
  if (status === "accepted" || status === "rejected") return null;

  const isFollowUp = status === "sent";
  const hasEmail = !!customerEmail;
  const label = isFollowUp ? "Send påmindelse" : "Send tilbud";

  async function handleConfirm() {
    setSending(true);
    setError(null);
    const result = isFollowUp ? await sendQuoteFollowUpAction(quoteId) : await sendQuoteAction(quoteId);
    setSending(false);
    if (result.error) {
      setError(result.error);
      showToast(result.error, "error");
      return;
    }
    setOpen(false);
    showToast(isFollowUp ? "Påmindelse sendt" : "Tilbud sendt");
    router.refresh();
  }

  return (
    <>
      <div className="flex flex-col items-end gap-1">
        <Button onClick={() => setOpen(true)} disabled={hasUnsavedChanges} className="disabled:opacity-50">
          {label}
        </Button>
        {hasUnsavedChanges && (
          <p className="font-label-md text-label-md text-on-surface-variant">
            Gem dine ændringer, før du sender tilbuddet.
          </p>
        )}
      </div>
      {open && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-surface-container-lowest rounded-xl p-container-padding w-full max-w-md space-y-4">
            <h3 className="font-headline-md text-headline-md text-on-surface">{label}</h3>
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
                <span className="text-on-surface-variant">Linjer: </span>
                {lineItemCount}
              </p>
              <p className="font-body-md text-body-md text-on-surface">
                <span className="text-on-surface-variant">Total (inkl. moms): </span>
                {formatKr(totalInclVat)}
              </p>
            </div>
            {!hasEmail && (
              <p className="font-body-md text-body-md text-error">
                Kunden har ingen e-mailadresse registreret direkte. Har kunden en primær kontaktperson med en
                e-mailadresse, bruges den i stedet.
              </p>
            )}
            {error && <p className="font-body-md text-body-md text-error">{error}</p>}
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => setOpen(false)} disabled={sending}>
                Annuller
              </Button>
              <Button type="button" onClick={handleConfirm} disabled={sending}>
                {sending ? "Sender…" : label}
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
