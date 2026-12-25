"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { acceptQuoteAction, rejectQuoteAction } from "@/app/tilbud-svar/[token]/actions";

type Mode = "idle" | "accept" | "reject";

export function AcceptRejectForm({ token }: { token: string }) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("idle");
  const [name, setName] = useState("");
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function reset() {
    setMode("idle");
    setName("");
    setReason("");
    setError(null);
  }

  async function handleSubmit() {
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError("Angiv venligst dit navn");
      return;
    }

    setSubmitting(true);
    setError(null);
    const result =
      mode === "accept"
        ? await acceptQuoteAction(token, trimmedName)
        : await rejectQuoteAction(token, trimmedName, reason.trim() || undefined);
    setSubmitting(false);

    if (result.error) {
      setError(result.error);
      return;
    }
    router.refresh();
  }

  if (mode === "idle") {
    return (
      <div className="flex flex-wrap gap-3">
        <Button onClick={() => setMode("accept")}>Accepter tilbud</Button>
        <Button variant="secondary" onClick={() => setMode("reject")}>
          Afvis tilbud
        </Button>
      </div>
    );
  }

  const isAccept = mode === "accept";

  return (
    <div className="space-y-4 max-w-md">
      <h3 className="font-title-lg text-title-lg text-on-surface">
        {isAccept ? "Accepter tilbud" : "Afvis tilbud"}
      </h3>
      <label className="block space-y-1">
        <span className="font-label-md text-label-md text-on-surface-variant">Dit navn</span>
        <Input value={name} onChange={(e) => setName(e.target.value)} disabled={submitting} />
      </label>
      {!isAccept && (
        <label className="block space-y-1">
          <span className="font-label-md text-label-md text-on-surface-variant">Begrundelse (valgfri)</span>
          <textarea
            className="w-full bg-surface-container-lowest border border-outline-variant rounded-lg px-3 py-2 font-body-md text-body-md focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-shadow"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            disabled={submitting}
            rows={3}
          />
        </label>
      )}
      {error && <p className="font-body-md text-body-md text-error">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={reset} disabled={submitting}>
          Annuller
        </Button>
        <Button type="button" onClick={handleSubmit} disabled={submitting}>
          {submitting ? "Sender…" : isAccept ? "Bekræft accept" : "Bekræft afvisning"}
        </Button>
      </div>
    </div>
  );
}
