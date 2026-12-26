"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import {
  createCatalogItemAction,
  deleteCatalogItemAction,
  listCatalogItemsForSupplierAction,
  searchCatalogBestPriceAction,
} from "@/app/(owner)/materialer/actions";
import { CatalogImportDialog } from "./catalog-import-dialog";

interface BestPriceMatch {
  supplierId: number;
  supplierName: string;
  catalogItemId: number;
  itemName: string;
  rawPrice: number;
  effectivePrice: number;
}

interface Supplier {
  id: number;
  name: string;
}

interface CatalogItem {
  id: number;
  name: string;
  sku: string | null;
  unit: string | null;
  unitPrice: number;
}

function formatPrice(price: number): string {
  return price.toLocaleString("da-DK", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function CatalogBrowser({ suppliers }: { suppliers: Supplier[] }) {
  const [supplierId, setSupplierId] = useState<number | null>(suppliers[0]?.id ?? null);
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const router = useRouter();
  const { showToast } = useToast();

  const [bestPriceQuery, setBestPriceQuery] = useState("");
  const [bestPriceResults, setBestPriceResults] = useState<BestPriceMatch[] | null>(null);
  const [bestPricePending, setBestPricePending] = useState(false);

  async function handleBestPriceSearch() {
    setBestPricePending(true);
    try {
      const result = await searchCatalogBestPriceAction(bestPriceQuery);
      if (result.error) {
        showToast(result.error, "error");
        return;
      }
      setBestPriceResults(result.matches ?? []);
    } finally {
      setBestPricePending(false);
    }
  }

  async function loadItems(id: number) {
    setLoading(true);
    try {
      const result = await listCatalogItemsForSupplierAction(id);
      setItems(result.items ?? []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (supplierId !== null) loadItems(supplierId);
  }, [supplierId]);

  async function handleDelete(id: number) {
    setIsPending(true);
    try {
      const result = await deleteCatalogItemAction(id);
      if (result.error) {
        showToast(result.error, "error");
      } else {
        showToast("Vare slettet");
        if (supplierId !== null) await loadItems(supplierId);
        router.refresh();
      }
    } finally {
      setIsPending(false);
    }
  }

  if (suppliers.length === 0) {
    return <p className="font-body-md text-body-md text-on-surface-variant">Opret en leverandør for at komme i gang med kataloget.</p>;
  }

  return (
    <div className="space-y-6">
      <div className="bg-surface-container-lowest border border-surface-variant rounded-xl p-4 space-y-3">
        <h3 className="font-label-md text-label-md text-on-surface-variant uppercase">Søg bedste pris på tværs af leverandører</h3>
        <div className="flex flex-wrap gap-2">
          <Input
            aria-label="Søg bedste pris"
            placeholder="Varenavn"
            value={bestPriceQuery}
            onChange={(e) => setBestPriceQuery(e.target.value)}
            className="flex-1 min-w-[180px]"
          />
          <Button type="button" onClick={handleBestPriceSearch} disabled={bestPricePending || !bestPriceQuery.trim()}>
            {bestPricePending ? "Søger…" : "Søg"}
          </Button>
        </div>
        {bestPriceResults && bestPriceResults.length === 0 && (
          <p className="font-body-md text-body-md text-on-surface-variant">Ingen varer fundet med det navn.</p>
        )}
        {bestPriceResults && bestPriceResults.length > 0 && (
          <div className="rounded-lg border border-surface-variant divide-y divide-surface-variant">
            {bestPriceResults.map((match) => (
              <div key={match.catalogItemId} className="flex items-center justify-between gap-3 p-3">
                <div>
                  <p className="font-body-md text-body-md text-on-surface">{match.itemName}</p>
                  <p className="font-label-md text-label-md text-on-surface-variant">{match.supplierName}</p>
                </div>
                <p className="font-body-md text-body-md text-on-surface font-medium whitespace-nowrap">{formatPrice(match.effectivePrice)} kr.</p>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3 justify-between">
        <select
          value={supplierId ?? ""}
          onChange={(e) => setSupplierId(Number(e.target.value))}
          className="rounded-lg border border-outline-variant bg-surface px-3 py-2 font-body-md text-body-md text-on-surface"
        >
          {suppliers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        {supplierId !== null && <CatalogImportDialog supplierId={supplierId} />}
      </div>

      {supplierId !== null && (
        <form
          ref={formRef}
          className="bg-surface-container-lowest border border-surface-variant rounded-xl p-4 flex flex-wrap gap-2 items-start"
          action={async (formData) => {
            const result = await createCatalogItemAction(supplierId, formData);
            if (result.error) {
              setError(result.error);
            } else {
              setError(null);
              formRef.current?.reset();
              showToast("Vare tilføjet");
              await loadItems(supplierId);
              router.refresh();
            }
          }}
        >
          <Input name="name" placeholder="Varenavn" required className="flex-1 min-w-[140px]" />
          <Input name="sku" placeholder="Varenr." className="sm:w-28" />
          <Input name="unit" placeholder="Enhed" className="sm:w-24" />
          <Input name="unitPrice" type="number" step="0.01" min={0} placeholder="Pris" required className="sm:w-28" />
          <Button type="submit">Tilføj</Button>
        </form>
      )}
      {error && <p className="font-body-md text-body-md text-error">{error}</p>}

      {loading ? (
        <p className="font-body-md text-body-md text-on-surface-variant">Henter…</p>
      ) : items.length === 0 ? (
        <p className="font-body-md text-body-md text-on-surface-variant">Ingen varer i kataloget for denne leverandør endnu.</p>
      ) : (
        <div className="bg-surface-container-lowest rounded-xl border border-surface-variant divide-y divide-surface-variant">
          {items.map((item) => (
            <div key={item.id} className="flex items-center gap-3 p-4">
              <div className="flex-1 min-w-0">
                <p className="font-body-md text-body-md text-on-surface font-medium">{item.name}</p>
                <p className="font-label-md text-label-md text-on-surface-variant">
                  {[item.sku, item.unit].filter(Boolean).join(" · ") || "Ingen detaljer"}
                </p>
              </div>
              <p className="font-body-md text-body-md text-on-surface">{formatPrice(item.unitPrice)} kr.</p>
              <button
                type="button"
                disabled={isPending}
                onClick={() => handleDelete(item.id)}
                aria-label={`Slet ${item.name}`}
                className="p-2 rounded-lg text-error hover:bg-error-container disabled:opacity-50 transition-colors"
              >
                <span className="material-symbols-outlined text-[18px]">delete</span>
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
