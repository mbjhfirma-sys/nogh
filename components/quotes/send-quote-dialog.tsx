"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { sendQuoteAction, sendQuoteFollowUpAction } from "@/app/(owner)/tilbud/actions";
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
  /** Only checks customers.email, not the primary-contact fallback
   * resolveQuoteRecipientEmail also applies server-side - see the Task 12
   * report. */
  customerEmail: string | null;
  lineItemCount: number;
  totalInclVat: number;
}) {
  const router = useRouter();
  const { showToast } = useToast();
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
      <Button onClick={() => setOpen(true)}>{label}</Button>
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
                Kunden har ingen e-mailadresse. Tilføj en e-mailadresse på kunden, før tilbuddet kan sendes.
              </p>
            )}
            {error && <p className="font-body-md text-body-md text-error">{error}</p>}
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => setOpen(false)} disabled={sending}>
                Annuller
              </Button>
              <Button type="button" onClick={handleConfirm} disabled={sending || !hasEmail}>
                {sending ? "Sender…" : label}
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
