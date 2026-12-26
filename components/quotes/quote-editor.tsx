"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { listCustomerAddressesAction } from "@/app/(owner)/projekter/actions";
import { createQuoteAction, updateQuoteDraftAction } from "@/app/(owner)/tilbud/actions";
import { computeQuoteTotals, groupLineItemsBySection, type QuoteLineItemInput } from "@/lib/quote-calculations";
import { QuoteTotalsCard } from "./quote-totals-card";
import { useReportUnsavedQuoteChanges } from "./quote-unsaved-changes";
import type { Customer, CustomerAddress } from "@/lib/data/customers";
import type { Quote, QuoteLineItem } from "@/lib/data/quotes";

type LineItemRow = {
  key: string;
  description: string;
  category: string;
  quantity: string;
  unit: string;
  costPricePerUnit: string;
  sellPricePerUnit: string;
  sectionName: string;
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
  }));
}

export function QuoteEditor({
  customers,
  quote,
}: {
  customers: Customer[];
  /** Omitted for the create flow. Present (with its line items) for the edit
   * flow - editing is only ever allowed while status is "draft", matching
   * updateQuoteDraft's own server-side guard ("Kun kladder kan redigeres"). */
  quote?: Quote & { lineItems: QuoteLineItem[] };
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

  const parsedLineItems: (QuoteLineItemInput & {
    description: string;
    category: string;
    unit: string;
    sectionName: string | null;
  })[] = lineItems.map((row) => ({
    description: row.description,
    category: row.category,
    quantity: toNumber(row.quantity),
    unit: row.unit,
    costPricePerUnit: toNumber(row.costPricePerUnit),
    sellPricePerUnit: toNumber(row.sellPricePerUnit),
    sectionName: row.sectionName || null,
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
          <Button type="button" variant="secondary" disabled={disabled} onClick={addRow}>
            Tilføj linje
          </Button>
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
                        onChange={(e) => updateRow(row.key, { description: e.target.value })}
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
                        onChange={(e) => updateRow(row.key, { costPricePerUnit: e.target.value })}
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
    </form>
  );
}
