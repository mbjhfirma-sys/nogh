"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { regeneratePublicFormKeyAction } from "@/app/(owner)/indstillinger/actions";

function snippetFor(appUrl: string, key: string): string {
  return `<div id="simpledesk-inquiry-form"></div>\n<script src="${appUrl}/inquiry-widget.js" data-key="${key}"></script>`;
}

export function EmbedFormPanel({ initialKey, appUrl }: { initialKey: string | null; appUrl: string }) {
  const [key, setKey] = useState(initialKey);
  const [pending, setPending] = useState(false);
  const { showToast } = useToast();

  async function handleGenerate() {
    setPending(true);
    try {
      const result = await regeneratePublicFormKeyAction();
      if (result.error) {
        showToast(result.error, "error");
        return;
      }
      setKey(result.key ?? null);
      showToast("Ny nøgle genereret");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-4">
      <p className="font-body-md text-body-md text-on-surface-variant">
        Indsæt denne kode på jeres egen hjemmeside for at modtage henvendelser direkte i Henvendelser-oversigten.
      </p>

      {key && (
        <pre className="font-body-md text-[12px] text-on-surface bg-surface-container-lowest border border-outline-variant rounded-lg px-3 py-2 overflow-x-auto whitespace-pre-wrap break-all">
          {snippetFor(appUrl, key)}
        </pre>
      )}

      {key && (
        <p className="font-label-md text-label-md text-on-surface-variant">
          Genererer du en ny nøgle, holder en tidligere indsat kode op med at virke.
        </p>
      )}

      <div className="flex justify-end">
        <Button type="button" variant="secondary" disabled={pending} onClick={handleGenerate}>
          {pending ? "Genererer…" : key ? "Generér ny nøgle" : "Generér indlejringskode"}
        </Button>
      </div>
    </div>
  );
}
