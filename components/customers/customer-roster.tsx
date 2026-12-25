"use client";

import { useMemo, useRef, useState, type ChangeEvent } from "react";
import { CustomerCard, type CustomerListItem } from "./customer-card";
import { NewCustomerDialog } from "./new-customer-dialog";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { importCustomersAction } from "@/app/(owner)/kunder/actions";
import type { ImportRowResult } from "@/lib/customer-import";

export function CustomerRoster({ customers }: { customers: CustomerListItem[] }) {
  const [search, setSearch] = useState("");
  const [importPending, setImportPending] = useState(false);
  const [importResults, setImportResults] = useState<ImportRowResult[] | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { showToast } = useToast();

  const filtered = useMemo(() => {
    const searchLower = search.trim().toLowerCase();
    if (!searchLower) return customers;
    return customers.filter((c) => c.name.toLowerCase().includes(searchLower));
  }, [customers, search]);

  async function handleImportFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setImportPending(true);
    setImportResults(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const result = await importCustomersAction(formData);
      if (result.error) {
        showToast(result.error, "error");
        return;
      }
      const rows = result.data ?? [];
      setImportResults(rows);
      const failedCount = rows.filter((r) => !r.success).length;
      showToast(`${rows.length - failedCount} oprettet, ${failedCount} fejlede`, failedCount > 0 ? "error" : "success");
    } finally {
      setImportPending(false);
    }
  }

  const failedImportRows = importResults?.filter((r) => !r.success) ?? [];

  return (
    <div className="space-y-gutter">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-headline-lg text-headline-lg text-on-surface">Kunder</h2>
          <p className="font-body-md text-body-md text-on-surface-variant mt-1">
            {customers.length} kunde{customers.length === 1 ? "" : "r"}
          </p>
        </div>
        <div className="flex items-center gap-3 min-w-0 flex-wrap sm:flex-nowrap">
          <div className="flex items-center gap-2 px-3.5 py-2 rounded-[10px] bg-surface-container-lowest border border-outline-variant w-full sm:w-56 min-w-0">
            <span className="material-symbols-outlined text-[16px] text-on-surface-variant">search</span>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Søg kunde"
              className="flex-1 min-w-0 bg-transparent outline-none font-body-md text-body-md text-on-surface placeholder:text-on-surface-variant"
            />
          </div>
          <Button type="button" variant="secondary" onClick={() => fileInputRef.current?.click()} disabled={importPending}>
            {importPending ? "Importerer…" : "Importér fra Excel"}
          </Button>
          <input ref={fileInputRef} type="file" accept=".xlsx" className="hidden" onChange={handleImportFileChange} />
          <NewCustomerDialog />
        </div>
      </div>

      {failedImportRows.length > 0 && (
        <div className="rounded-[10px] border border-error/40 bg-error-container/40 px-4 py-3 space-y-1">
          <p className="font-label-md text-label-md text-on-surface">
            {failedImportRows.length} række{failedImportRows.length === 1 ? "" : "r"} kunne ikke importeres:
          </p>
          <ul className="font-body-md text-body-md text-on-surface-variant list-disc list-inside">
            {failedImportRows.map((r) => (
              <li key={r.row}>
                Række {r.row}: {r.error}
              </li>
            ))}
          </ul>
        </div>
      )}

      {filtered.length === 0 ? (
        <p className="font-body-md text-body-md text-on-surface-variant">Ingen kunder fundet.</p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-gutter">
          {filtered.map((customer) => (
            <CustomerCard key={customer.id} customer={customer} />
          ))}
        </div>
      )}
    </div>
  );
}
