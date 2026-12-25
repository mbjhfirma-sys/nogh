"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { listQuoteVersionsAction, createNewVersionAction } from "@/app/(owner)/tilbud/actions";
import { QuoteStatusBadge } from "./quote-status-badge";
import type { Quote } from "@/lib/data/quotes";

export function QuoteVersionHistory({
  quoteNumber,
  currentQuoteId,
}: {
  quoteNumber: string;
  currentQuoteId: number;
}) {
  const router = useRouter();
  const { showToast } = useToast();
  const [versions, setVersions] = useState<Quote[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const result = await listQuoteVersionsAction(quoteNumber);
      if (cancelled) return;
      setVersions(result.data ?? []);
      setError(result.error ?? null);
    })();
    return () => {
      cancelled = true;
    };
  }, [quoteNumber]);

  async function handleNewVersion() {
    setCreating(true);
    const result = await createNewVersionAction(currentQuoteId);
    setCreating(false);
    if (result.error) {
      showToast(result.error, "error");
      return;
    }
    if (result.data) {
      showToast("Ny version oprettet");
      router.push(`/tilbud/${result.data.id}`);
    }
  }

  // createNewVersion itself throws for a draft source ("Et udkast redigeres
  // direkte...") - only offered once the fetched list confirms the current
  // version isn't one, rather than guessing from props.
  const current = versions?.find((v) => v.id === currentQuoteId);
  const canCreateNewVersion = current != null && current.status !== "draft";

  return (
    <div className="bg-surface-container-lowest border border-surface-variant rounded-xl p-5 space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="font-label-md text-label-md text-on-surface-variant uppercase">
          Versioner{quoteNumber && ` · ${quoteNumber}`}
        </h3>
        {canCreateNewVersion && (
          <Button type="button" variant="secondary" disabled={creating} onClick={handleNewVersion}>
            {creating ? "Opretter…" : "Opret ny version"}
          </Button>
        )}
      </div>
      {error && <p className="font-body-md text-body-md text-error">{error}</p>}
      {versions == null && !error && (
        <p className="font-body-md text-body-md text-on-surface-variant">Indlæser…</p>
      )}
      {versions && versions.length > 0 && (
        <ul className="space-y-2">
          {versions.map((v) => (
            <li key={v.id} className="flex items-center justify-between">
              <Link
                href={`/tilbud/${v.id}`}
                className={
                  v.id === currentQuoteId
                    ? "font-body-md text-body-md text-on-surface font-semibold hover:text-primary"
                    : "font-body-md text-body-md text-on-surface hover:text-primary"
                }
              >
                Version {v.version}
              </Link>
              <QuoteStatusBadge status={v.status} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
