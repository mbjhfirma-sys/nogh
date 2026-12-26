"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { listCustomerAddressesAction } from "@/app/(owner)/projekter/actions";
import { createQuoteAction, updateQuoteDraftAction } from "@/app/(owner)/tilbud/actions";
import { draftQuoteLineItemsAction } from "@/app/(owner)/tilbud/ai-draft-actions";
import { searchCatalogAction } from "@/app/(owner)/tilbud/catalog-search-actions";
import { computeQuoteTotals, groupLineItemsBySection, type QuoteLineItemInput } from "@/lib/quote-calculations";
import { QuoteTotalsCard } from "./quote-totals-card";
import { useReportUnsavedQuoteChanges } from "./quote-unsaved-changes";
import type { Customer, CustomerAddress } from "@/lib/data/customers";
import type { Quote, QuoteLineItem } from "@/lib/data/quotes";
import type { DraftedLineItem } from "@/lib/ai/quote-draft";

type LineItemRow = {
  key: string;
  description: string;
  category: string;
  quantity: string;
  unit: string;
  costPricePerUnit: string;
  sellPricePerUnit: string;
  sectionName: string;
  // Set only when this row came from an AI draft with no grounded price
  // (lib/ai/quote-draft.ts) - never set by any manual edit.
  needsPricing: boolean;
  // Set when a catalog search result was picked for this row (or the row
  // came from a stored quote line item already linked to one) - cleared by
  // any manual edit to description/costPricePerUnit, since those edits
  // would otherwise silently drift from what the link implies.
  catalogItemId: number | null;
};

function toNumber(value: string): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function emptyRow(key: string): LineItemRow {
  return {
    key,
    description: "",
    category: "",
    quantity: "1",
    unit: "",
    costPricePerUnit: "0",
    sellPricePerUnit: "0",
    sectionName: "",
    needsPricing: false,
    catalogItemId: null,
  };
}

function rowsFromQuote(quoteLineItems: QuoteLineItem[], makeKey: () => string): LineItemRow[] {
  if (quoteLineItems.length === 0) return [emptyRow(makeKey())];
  return quoteLineItems.map((item) => ({
    key: makeKey(),
    description: item.description,
    category: item.category ?? "",
    quantity: String(item.quantity),
    unit: item.unit ?? "",
    costPricePerUnit: String(item.costPricePerUnit),
    sellPricePerUnit: String(item.sellPricePerUnit),
    sectionName: item.sectionName ?? "",
    needsPricing: item.needsPricing ?? false,
    catalogItemId: item.catalogItemId ?? null,
  }));
}

function rowFromDraftedLineItem(line: DraftedLineItem, key: string): LineItemRow {
  return {
    key,
    description: line.description,
    category: line.category ?? "",
    quantity: String(line.quantity),
    unit: line.unit ?? "",
    costPricePerUnit: String(line.costPricePerUnit),
    sellPricePerUnit: String(line.sellPricePerUnit),
    sectionName: line.sectionName ?? "",
    needsPricing: line.needsPricing,
    catalogItemId: null,
  };
}

export function QuoteEditor({
  customers,
  quote,
  aiDraftingConfigured = false,
}: {
  customers: Customer[];
  /** Omitted for the create flow. Present (with its line items) for the edit
   * flow - editing is only ever allowed while status is "draft", matching
   * updateQuoteDraft's own server-side guard ("Kun kladder kan redigeres"). */
  quote?: Quote & { lineItems: QuoteLineItem[] };
  /** isAiDraftingConfigured() (lib/ai/quote-draft.ts), read server-side by the
   * owning page and passed down - this client component never reads
   * process.env itself. */
  aiDraftingConfigured?: boolean;
}) {
  const router = useRouter();
  const { showToast } = useToast();
  const isEdit = quote != null;
  const readOnly = quote != null && quote.status !== "draft";

  const nextRowKey = useRef(0);
  function makeRowKey(): string {
    nextRowKey.current += 1;
    return `row-${nextRowKey.current}`;
  }

  const [customerId, setCustomerId] = useState(quote ? String(quote.customerId) : "");
  const [addresses, setAddresses] = useState<CustomerAddress[]>([]);
  const [addressId, setAddressId] = useState(quote?.customerAddressId != null ? String(quote.customerAddressId) : "");
  const [addressesPending, setAddressesPending] = useState(false);
  const [addressesError, setAddressesError] = useState<string | null>(null);
  const [title, setTitle] = useState(quote?.title ?? "");
  const [discountPercent, setDiscountPercent] = useState(
    quote?.discountPercent != null ? String(quote.discountPercent) : ""
  );
  const [lineItems, setLineItems] = useState<LineItemRow[]>(() =>
    quote ? rowsFromQuote(quote.lineItems, makeRowKey) : [emptyRow(makeRowKey())]
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [aiDialogOpen, setAiDialogOpen] = useState(false);
  const [aiJobDescription, setAiJobDescription] = useState("");
  const [aiPending, setAiPending] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const [catalogSearchRowKey, setCatalogSearchRowKey] = useState<string | null>(null);
  const [catalogSearchQuery, setCatalogSearchQuery] = useState("");
  const [catalogSearchPending, setCatalogSearchPending] = useState(false);
  const [catalogSearchError, setCatalogSearchError] = useState<string | null>(null);
  const [catalogSearchResults, setCatalogSearchResults] = useState<
    Awaited<ReturnType<typeof searchCatalogAction>>["matches"] | null
  >(null);

  const formSnapshot = JSON.stringify([
    customerId,
    addressId,
    title,
    discountPercent,
    lineItems.map(({ key: _key, ...fields }) => fields),
  ]);
  const [savedSnapshot, setSavedSnapshot] = useState(formSnapshot);
  useReportUnsavedQuoteChanges(!readOnly && formSnapshot !== savedSnapshot);

  // Bumped per load, same race guard as edit-project-dialog.tsx: a slow
  // response for a since-deselected customer is dropped rather than
  // overwriting the addresses of whichever customer is selected now.
  const latestLoad = useRef(0);

  async function loadAddresses(id: string) {
    const load = ++latestLoad.current;
    setAddresses([]);
    setAddressesError(null);
    setAddressesPending(!!id);
    if (!id) return;

    let result: Awaited<ReturnType<typeof listCustomerAddressesAction>>;
    try {
      result = await listCustomerAddressesAction(Number(id));
    } catch {
      result = { error: "Kunne ikke hente adresser" };
    }
    if (load !== latestLoad.current) return;
    setAddresses(result.data ?? []);
    setAddressesError(result.error ?? null);
    setAddressesPending(false);
  }

  useEffect(() => {
    if (quote?.customerId != null) loadAddresses(String(quote.customerId));
    // Load the quote's existing customer's addresses exactly once on mount;
    // later customer changes go through handleCustomerChange instead.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleCustomerChange(value: string) {
    setCustomerId(value);
    setAddressId("");
    await loadAddresses(value);
  }

  function updateRow(key: string, patch: Partial<LineItemRow>) {
    setLineItems((rows) => rows.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  }

  function addRow() {
    setLineItems((rows) => [...rows, emptyRow(makeRowKey())]);
  }

  function removeRow(key: string) {
    setLineItems((rows) => rows.filter((row) => row.key !== key));
  }

  function moveRow(key: string, direction: -1 | 1) {
    setLineItems((rows) => {
      const index = rows.findIndex((row) => row.key === key);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= rows.length) return rows;
      const next = [...rows];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  function openCatalogSearch(row: { key: string; description: string }) {
    setCatalogSearchRowKey(row.key);
    setCatalogSearchQuery(row.description);
    setCatalogSearchResults(null);
    setCatalogSearchError(null);
  }

  function closeCatalogSearch() {
    setCatalogSearchRowKey(null);
    setCatalogSearchResults(null);
    setCatalogSearchError(null);
  }

  async function handleCatalogSearch() {
    setCatalogSearchPending(true);
    setCatalogSearchError(null);
    try {
      const result = await searchCatalogAction(catalogSearchQuery);
      if (result.error) {
        setCatalogSearchError(result.error);
        return;
      }
      setCatalogSearchResults(result.matches ?? []);
    } finally {
      setCatalogSearchPending(false);
    }
  }

  function pickCatalogResult(rowKey: string, match: { catalogItemId: number; itemName: string; effectivePrice: number }) {
    updateRow(rowKey, {
      description: match.itemName,
      costPricePerUnit: String(match.effectivePrice),
      catalogItemId: match.catalogItemId,
    });
    closeCatalogSearch();
  }

  const parsedLineItems: (QuoteLineItemInput & {
    description: string;
    category: string;
    unit: string;
    sectionName: string | null;
    needsPricing: boolean;
    catalogItemId: number | null;
  })[] = lineItems.map((row) => ({
    description: row.description,
    category: row.category,
    quantity: toNumber(row.quantity),
    unit: row.unit,
    costPricePerUnit: toNumber(row.costPricePerUnit),
    sellPricePerUnit: toNumber(row.sellPricePerUnit),
    sectionName: row.sectionName || null,
    needsPricing: row.needsPricing,
    catalogItemId: row.catalogItemId,
  }));
  const parsedDiscount = discountPercent === "" ? null : toNumber(discountPercent);
  const totals = computeQuoteTotals(parsedLineItems, parsedDiscount);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (readOnly) return;
    if (!isEdit && !customerId) {
      setError("Kunde er påkrævet");
      return;
    }

    setSaving(true);
    setError(null);

    // Full-resubmission semantics: updateQuoteDraft treats an omitted
    // customerAddressId/discountPercent as "clear to null", not "leave
    // unchanged" - so every save, touched or not, sends every field.
    const baseInput = {
      customerAddressId: addressId ? Number(addressId) : null,
      title,
      discountPercent: parsedDiscount,
      lineItems: parsedLineItems,
    };

    const result = isEdit
      ? await updateQuoteDraftAction(quote.id, { ...baseInput, customerId: customerId ? Number(customerId) : undefined })
      : await createQuoteAction({ ...baseInput, customerId: Number(customerId) });

    setSaving(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    if (!isEdit && result.data) {
      showToast("Tilbud oprettet");
      router.push(`/tilbud/${result.data.id}`);
      return;
    }
    // Inputs are disabled while saving, so this is exactly what was stored.
    setSavedSnapshot(formSnapshot);
    showToast("Tilbud opdateret");
    router.refresh();
  }

  async function handleAiDraft() {
    setAiPending(true);
    setAiError(null);
    const result = await draftQuoteLineItemsAction(aiJobDescription);
    setAiPending(false);
    if (!result.ok) {
      setAiError(result.error);
      showToast(result.error, "error");
      return;
    }
    setLineItems((rows) => [...rows, ...result.lineItems.map((line) => rowFromDraftedLineItem(line, makeRowKey()))]);
    setAiDialogOpen(false);
    setAiJobDescription("");
    showToast("Linjer tilføjet fra AI-udkast");
  }

  const disabled = readOnly || saving;

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {readOnly && (
        <p className="font-body-md text-body-md text-on-surface-variant bg-surface-container-low border border-surface-variant rounded-lg px-4 py-3">
          Kun kladder kan redigeres.
        </p>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Kunde</label>
          <select
            name="customerId"
            value={customerId}
            disabled={disabled}
            onChange={(e) => handleCustomerChange(e.target.value)}
            className="w-full bg-surface-container-lowest border border-outline-variant rounded-lg px-3 py-2 font-body-md text-body-md text-on-surface focus:outline-none focus:border-primary disabled:opacity-50"
          >
            <option value="">Vælg kunde</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Adresse</label>
          <select
            name="customerAddressId"
            value={addressId}
            disabled={disabled || !customerId || addressesPending || addressesError !== null}
            onChange={(e) => setAddressId(e.target.value)}
            className="w-full bg-surface-container-lowest border border-outline-variant rounded-lg px-3 py-2 font-body-md text-body-md text-on-surface focus:outline-none focus:border-primary disabled:opacity-50"
          >
            <option value="">Ingen</option>
            {addresses.map((a) => (
              <option key={a.id} value={a.id}>
                {a.address}
              </option>
            ))}
          </select>
          {addressesError && <p className="font-body-md text-[12px] text-error mt-1">{addressesError}</p>}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Titel</label>
          <Input name="title" value={title} disabled={disabled} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div>
          <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Rabat (%)</label>
          <Input
            name="discountPercent"
            type="number"
            min={0}
            max={100}
            step="any"
            value={discountPercent}
            disabled={disabled}
            onChange={(e) => setDiscountPercent(e.target.value)}
          />
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between mb-2">
          <h3 className="font-label-md text-label-md text-on-surface-variant uppercase">Linjer</h3>
          <div className="flex gap-2">
            {aiDraftingConfigured && (
              <Button type="button" variant="secondary" disabled={disabled} onClick={() => setAiDialogOpen(true)}>
                Generér med AI
              </Button>
            )}
            <Button type="button" variant="secondary" disabled={disabled} onClick={addRow}>
              Tilføj linje
            </Button>
          </div>
        </div>
        <div className="hidden sm:flex gap-2 px-0.5 mb-1">
          <span className="flex-[2] min-w-[160px] font-label-md text-[11px] text-on-surface-variant uppercase">
            Beskrivelse
          </span>
          <span className="w-28 font-label-md text-[11px] text-on-surface-variant uppercase">Kategori</span>
          <span className="w-20 font-label-md text-[11px] text-on-surface-variant uppercase">Antal</span>
          <span className="w-20 font-label-md text-[11px] text-on-surface-variant uppercase">Enhed</span>
          <span className="w-24 font-label-md text-[11px] text-on-surface-variant uppercase">Kostpris/enhed</span>
          <span className="w-24 font-label-md text-[11px] text-on-surface-variant uppercase">Salgspris/enhed</span>
          <span className="w-32 font-label-md text-[11px] text-on-surface-variant uppercase">Sektion</span>
          <span className="w-[68px]" />
        </div>
        <div className="space-y-4">
          {groupLineItemsBySection(
            lineItems.map((row, position) => ({ ...row, position, sectionName: row.sectionName || null }))
          ).map((group) => (
            <div key={group.sectionName ?? "__ungrouped__"} className="space-y-2">
              {group.sectionName !== null && (
                <h4 className="font-label-md text-label-md text-on-surface-variant">{group.sectionName}</h4>
              )}
              {group.items.map((row) => {
                const index = lineItems.findIndex((r) => r.key === row.key);
                return (
                  <div key={row.key} className="flex flex-wrap items-center gap-2">
                    <div className="flex-[2] min-w-[160px]">
                      <Input
                        aria-label="Beskrivelse"
                        placeholder="Beskrivelse"
                        value={row.description}
                        disabled={disabled}
                        onChange={(e) => updateRow(row.key, { description: e.target.value, catalogItemId: null })}
                      />
                    </div>
                    <div className="w-28">
                      <Input
                        aria-label="Kategori"
                        placeholder="Kategori"
                        value={row.category}
                        disabled={disabled}
                        onChange={(e) => updateRow(row.key, { category: e.target.value })}
                      />
                    </div>
                    <div className="w-20">
                      <Input
                        aria-label="Antal"
                        type="number"
                        step="any"
                        value={row.quantity}
                        disabled={disabled}
                        onChange={(e) => updateRow(row.key, { quantity: e.target.value })}
                      />
                    </div>
                    <div className="w-20">
                      <Input
                        aria-label="Enhed"
                        placeholder="Enhed"
                        value={row.unit}
                        disabled={disabled}
                        onChange={(e) => updateRow(row.key, { unit: e.target.value })}
                      />
                    </div>
                    <div className="w-24">
                      <Input
                        aria-label="Kostpris pr. enhed"
                        type="number"
                        step="any"
                        value={row.costPricePerUnit}
                        disabled={disabled}
                        onChange={(e) => updateRow(row.key, { costPricePerUnit: e.target.value, catalogItemId: null })}
                      />
                    </div>
                    <div className="w-24">
                      <Input
                        aria-label="Salgspris pr. enhed"
                        type="number"
                        step="any"
                        value={row.sellPricePerUnit}
                        disabled={disabled}
                        onChange={(e) => updateRow(row.key, { sellPricePerUnit: e.target.value })}
                      />
                    </div>
                    <div className="w-32">
                      <Input
                        aria-label="Sektion"
                        placeholder="Sektion (valgfri)"
                        value={row.sectionName ?? ""}
                        disabled={disabled}
                        onChange={(e) => updateRow(row.key, { sectionName: e.target.value })}
                      />
                    </div>
                    {row.needsPricing && (
                      <span className="px-2 py-0.5 rounded-full bg-error-container text-on-error-container font-label-md text-[11px] whitespace-nowrap">
                        Pris mangler
                      </span>
                    )}
                    {row.catalogItemId != null && (
                      <span className="px-2 py-0.5 rounded-full bg-primary/10 text-primary font-label-md text-[11px] whitespace-nowrap">
                        Fra katalog
                      </span>
                    )}
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => openCatalogSearch(row)}
                      className="font-label-md text-label-md text-primary hover:underline disabled:opacity-30 whitespace-nowrap"
                    >
                      Vælg fra katalog
                    </button>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        aria-label="Flyt op"
                        disabled={disabled || index === 0}
                        onClick={() => moveRow(row.key, -1)}
                        className="disabled:opacity-30 text-on-surface-variant hover:text-primary"
                      >
                        <span className="material-symbols-outlined text-[18px]">arrow_upward</span>
                      </button>
                      <button
                        type="button"
                        aria-label="Flyt ned"
                        disabled={disabled || index === lineItems.length - 1}
                        onClick={() => moveRow(row.key, 1)}
                        className="disabled:opacity-30 text-on-surface-variant hover:text-primary"
                      >
                        <span className="material-symbols-outlined text-[18px]">arrow_downward</span>
                      </button>
                      <button
                        type="button"
                        aria-label="Fjern linje"
                        disabled={disabled}
                        onClick={() => removeRow(row.key)}
                        className="disabled:opacity-30 text-error hover:text-error/80"
                      >
                        <span className="material-symbols-outlined text-[18px]">delete</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      {error && <p className="font-body-md text-body-md text-error">{error}</p>}

      <QuoteTotalsCard totals={totals} />

      {!readOnly && (
        <div className="flex justify-end">
          <Button type="submit" disabled={saving}>
            {isEdit ? "Gem" : "Opret tilbud"}
          </Button>
        </div>
      )}

      {aiDialogOpen && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-surface-container-lowest rounded-xl p-container-padding w-full max-w-md space-y-4">
            <h3 className="font-headline-md text-headline-md text-on-surface">Generér linjer med AI</h3>
            <div>
              <label className="block font-label-md text-label-md text-on-surface-variant mb-1">
                Beskriv opgaven
              </label>
              <textarea
                aria-label="Beskriv opgaven"
                value={aiJobDescription}
                disabled={aiPending}
                onChange={(e) => setAiJobDescription(e.target.value)}
                rows={4}
                className="w-full bg-surface-container-lowest border border-outline-variant rounded-lg px-3 py-2 font-body-md text-body-md text-on-surface focus:outline-none focus:border-primary disabled:opacity-50"
              />
            </div>
            {aiError && <p className="font-body-md text-body-md text-error">{aiError}</p>}
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="secondary"
                disabled={aiPending}
                onClick={() => {
                  setAiDialogOpen(false);
                  setAiError(null);
                }}
              >
                Annuller
              </Button>
              <Button type="button" disabled={aiPending || !aiJobDescription.trim()} onClick={handleAiDraft}>
                {aiPending ? "Genererer…" : "Generér"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {catalogSearchRowKey !== null && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-surface-container-lowest rounded-xl p-container-padding w-full max-w-md space-y-4">
            <h3 className="font-headline-md text-headline-md text-on-surface">Vælg fra katalog</h3>
            <div className="flex gap-2">
              <Input
                aria-label="Søg i katalog"
                value={catalogSearchQuery}
                onChange={(e) => setCatalogSearchQuery(e.target.value)}
                className="flex-1"
              />
              <Button type="button" disabled={catalogSearchPending || !catalogSearchQuery.trim()} onClick={handleCatalogSearch}>
                {catalogSearchPending ? "Søger…" : "Søg"}
              </Button>
            </div>
            {catalogSearchError && <p className="font-body-md text-body-md text-error">{catalogSearchError}</p>}
            {catalogSearchResults && catalogSearchResults.length === 0 && (
              <p className="font-body-md text-body-md text-on-surface-variant">Ingen varer fundet i kataloget.</p>
            )}
            {catalogSearchResults && catalogSearchResults.length > 0 && (
              <div className="rounded-lg border border-surface-variant divide-y divide-surface-variant">
                {catalogSearchResults.map((match) => (
                  <button
                    key={match.catalogItemId}
                    type="button"
                    onClick={() => pickCatalogResult(catalogSearchRowKey, match)}
                    className="w-full flex items-center justify-between gap-3 p-3 text-left hover:bg-surface-container transition-colors"
                  >
                    <div>
                      <p className="font-body-md text-body-md text-on-surface">{match.itemName}</p>
                      <p className="font-label-md text-label-md text-on-surface-variant">{match.supplierName}</p>
                    </div>
                    <p className="font-body-md text-body-md text-on-surface font-medium whitespace-nowrap">
                      {match.effectivePrice.toLocaleString("da-DK", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kr.
                    </p>
                  </button>
                ))}
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={closeCatalogSearch}>
                Luk
              </Button>
            </div>
          </div>
        </div>
      )}
    </form>
  );
}
