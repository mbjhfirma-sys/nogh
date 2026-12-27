"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { generateInvoiceFromQuoteAction, generateInvoiceFromProjectAction } from "@/app/(owner)/fakturaer/actions";

export type QuotePickerOption = { id: number; quoteNumber: string; title: string; customerName: string };
export type ProjectPickerOption = { id: number; name: string; address: string; customerName: string };

type Source = "quote" | "project";

export function GenerateInvoiceDialog({
  availableQuotes,
  availableProjects,
}: {
  availableQuotes: QuotePickerOption[];
  availableProjects: ProjectPickerOption[];
}) {
  const router = useRouter();
  const { showToast } = useToast();
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState<Source>("quote");
  const [selectedId, setSelectedId] = useState("");
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Set only after a from-project generation that skipped at least one
  // material (no cost on record) - the dialog then shows this note instead of
  // the picker form, per the design doc's "never invoice at a fabricated
  // price" rule, before the owner moves on to the created (voidable) draft.
  const [pendingResult, setPendingResult] = useState<{ invoiceId: number; skippedMaterials: string[] } | null>(null);

  function reset() {
    setSource("quote");
    setSelectedId("");
    setError(null);
    setPendingResult(null);
  }

  function goToInvoice(invoiceId: number) {
    setOpen(false);
    reset();
    router.push(`/fakturaer/${invoiceId}`);
  }

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedId) {
      setError("Vælg venligst en kilde til fakturaen");
      return;
    }

    setGenerating(true);
    setError(null);

    if (source === "quote") {
      const result = await generateInvoiceFromQuoteAction(Number(selectedId));
      setGenerating(false);
      if (result.error) {
        setError(result.error);
        showToast(result.error, "error");
        return;
      }
      showToast("Faktura oprettet");
      goToInvoice(result.data!.id);
      return;
    }

    const result = await generateInvoiceFromProjectAction(Number(selectedId));
    setGenerating(false);
    if (result.error) {
      setError(result.error);
      showToast(result.error, "error");
      return;
    }

    showToast("Faktura oprettet");
    if (result.data!.skippedMaterials.length > 0) {
      setPendingResult({ invoiceId: result.data!.invoice.id, skippedMaterials: result.data!.skippedMaterials });
      return;
    }
    goToInvoice(result.data!.invoice.id);
  }

  const hasOptions = source === "quote" ? availableQuotes.length > 0 : availableProjects.length > 0;

  return (
    <>
      <Button onClick={() => setOpen(true)}>Opret faktura</Button>
      {open && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-surface-container-lowest rounded-xl p-container-padding w-full max-w-md space-y-4">
            {pendingResult ? (
              <>
                <h3 className="font-headline-md text-headline-md text-on-surface">Faktura oprettet</h3>
                <p className="font-body-md text-body-md text-on-surface">
                  Følgende materialer kunne ikke faktureres, da der ikke er registreret en pris for dem:
                </p>
                <ul className="list-disc pl-5 space-y-1">
                  {pendingResult.skippedMaterials.map((item, index) => (
                    <li key={index} className="font-body-md text-body-md text-on-surface-variant">
                      {item}
                    </li>
                  ))}
                </ul>
                <div className="flex justify-end gap-2 pt-2">
                  <Button type="button" onClick={() => goToInvoice(pendingResult.invoiceId)}>
                    Gå til faktura
                  </Button>
                </div>
              </>
            ) : (
              <>
                <h3 className="font-headline-md text-headline-md text-on-surface">Opret faktura</h3>
                <form className="space-y-4" onSubmit={handleGenerate}>
                  <fieldset className="space-y-2">
                    <legend className="font-label-md text-label-md text-on-surface-variant">Kilde</legend>
                    <div className="flex gap-4">
                      <label className="flex items-center gap-1.5 font-body-md text-body-md text-on-surface">
                        <input
                          type="radio"
                          name="source"
                          aria-label="Fra tilbud"
                          checked={source === "quote"}
                          disabled={generating}
                          onChange={() => {
                            setSource("quote");
                            setSelectedId("");
                            setError(null);
                          }}
                        />
                        Fra tilbud
                      </label>
                      <label className="flex items-center gap-1.5 font-body-md text-body-md text-on-surface">
                        <input
                          type="radio"
                          name="source"
                          aria-label="Fra projekt"
                          checked={source === "project"}
                          disabled={generating}
                          onChange={() => {
                            setSource("project");
                            setSelectedId("");
                            setError(null);
                          }}
                        />
                        Fra projekt
                      </label>
                    </div>
                  </fieldset>

                  {source === "quote" ? (
                    <div>
                      <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Tilbud</label>
                      <select
                        name="quoteId"
                        value={selectedId}
                        disabled={generating || availableQuotes.length === 0}
                        onChange={(e) => setSelectedId(e.target.value)}
                        className="w-full bg-surface-container-lowest border border-outline-variant rounded-lg px-3 py-2 font-body-md text-body-md text-on-surface focus:outline-none focus:border-primary disabled:opacity-50"
                      >
                        <option value="">Vælg tilbud</option>
                        {availableQuotes.map((q) => (
                          <option key={q.id} value={q.id}>
                            {q.quoteNumber} · {q.title} — {q.customerName}
                          </option>
                        ))}
                      </select>
                      {availableQuotes.length === 0 && (
                        <p className="mt-1 font-label-md text-label-md text-on-surface-variant">
                          Ingen accepterede tilbud uden faktura.
                        </p>
                      )}
                    </div>
                  ) : (
                    <div>
                      <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Projekt</label>
                      <select
                        name="projectId"
                        value={selectedId}
                        disabled={generating || availableProjects.length === 0}
                        onChange={(e) => setSelectedId(e.target.value)}
                        className="w-full bg-surface-container-lowest border border-outline-variant rounded-lg px-3 py-2 font-body-md text-body-md text-on-surface focus:outline-none focus:border-primary disabled:opacity-50"
                      >
                        <option value="">Vælg projekt</option>
                        {availableProjects.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({p.address}) — {p.customerName}
                          </option>
                        ))}
                      </select>
                      {availableProjects.length === 0 && (
                        <p className="mt-1 font-label-md text-label-md text-on-surface-variant">
                          Ingen projekter med en tilknyttet kunde.
                        </p>
                      )}
                    </div>
                  )}

                  {error && <p className="font-body-md text-body-md text-error">{error}</p>}

                  <div className="flex justify-end gap-2 pt-2">
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={generating}
                      onClick={() => {
                        setOpen(false);
                        reset();
                      }}
                    >
                      Annuller
                    </Button>
                    <Button type="submit" disabled={generating || !hasOptions}>
                      {generating ? "Opretter…" : "Generér faktura"}
                    </Button>
                  </div>
                </form>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
