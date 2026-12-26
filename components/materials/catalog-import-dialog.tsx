"use client";

import { useRef, useState, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { importCatalogAction } from "@/app/(owner)/materialer/actions";

export function CatalogImportDialog({ supplierId }: { supplierId: number }) {
  const [pending, setPending] = useState(false);
  const [failures, setFailures] = useState<{ row: number; reason: string }[] | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const { showToast } = useToast();

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setPending(true);
    setFailures(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const result = await importCatalogAction(supplierId, formData);
      if (result.error) {
        showToast(result.error, "error");
        return;
      }
      const created = result.created ?? 0;
      const rowFailures = result.failures ?? [];
      setFailures(rowFailures);
      showToast(`${created} oprettet, ${rowFailures.length} fejlede`, rowFailures.length > 0 ? "error" : "success");
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  return (
    <div>
      <Button type="button" variant="secondary" onClick={() => fileInputRef.current?.click()} disabled={pending}>
        {pending ? "Importerer…" : "Importér fra CSV"}
      </Button>
      <input ref={fileInputRef} type="file" accept=".csv" className="hidden" onChange={handleFileChange} />

      {failures && failures.length > 0 && (
        <div className="mt-3 rounded-[10px] border border-error/40 bg-error-container/40 px-4 py-3 space-y-1">
          <p className="font-label-md text-label-md text-on-surface">
            {failures.length} række{failures.length === 1 ? "" : "r"} kunne ikke importeres:
          </p>
          <ul className="font-body-md text-body-md text-on-surface-variant list-disc list-inside">
            {failures.map((f) => (
              <li key={f.row}>
                Række {f.row}: {f.reason}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
