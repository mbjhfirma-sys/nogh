"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/components/ui/toast";
import {
  getSupplierInvoiceAction,
  updateSupplierInvoiceFieldsAction,
  approveSupplierInvoiceAction,
  rejectSupplierInvoiceAction,
} from "@/app/(owner)/materialer/invoice-actions";

interface LineItem {
  id: number;
  description: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

interface InvoiceDetail {
  id: number;
  status: "pending_review" | "approved" | "rejected";
  blobUrl: string;
  filename: string;
  supplierId: number | null;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  extractedTotal: number | null;
  mismatchFlag: boolean;
  duplicateOfId: number | null;
  extractionFailed: boolean;
  lineItems: LineItem[];
}

interface Supplier {
  id: number;
  name: string;
}

// A locally-keyed editable row - distinct from LineItem.id (the persisted
// row's id), which a newly-added-in-the-dialog line doesn't have yet.
interface EditableLineItem {
  key: string;
  description: string;
  quantity: string;
  unitPrice: string;
}

function formatPrice(price: number): string {
  return price.toLocaleString("da-DK", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function toEditable(items: LineItem[]): EditableLineItem[] {
  return items.map((item) => ({
    key: `existing-${item.id}`,
    description: item.description,
    quantity: String(item.quantity),
    unitPrice: String(item.unitPrice),
  }));
}

export function InvoiceDetailDialog({
  invoiceId,
  suppliers,
  onClose,
}: {
  invoiceId: number;
  suppliers: Supplier[];
  onClose: () => void;
}) {
  const [invoice, setInvoice] = useState<InvoiceDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [supplierId, setSupplierId] = useState<string>("");
  const [lineItems, setLineItems] = useState<EditableLineItem[]>([]);
  const router = useRouter();
  const { showToast } = useToast();

  async function load() {
    setLoading(true);
    try {
      const result = await getSupplierInvoiceAction(invoiceId);
      if (result.invoice) {
        const loaded = result.invoice as InvoiceDetail;
        setInvoice(loaded);
        setInvoiceNumber(loaded.invoiceNumber ?? "");
        setSupplierId(loaded.supplierId !== null ? String(loaded.supplierId) : "");
        setLineItems(toEditable(loaded.lineItems));
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invoiceId]);

  function updateLine(key: string, field: "description" | "quantity" | "unitPrice", value: string) {
    setLineItems((prev) => prev.map((line) => (line.key === key ? { ...line, [field]: value } : line)));
  }

  function addLine() {
    setLineItems((prev) => [...prev, { key: `new-${Date.now()}`, description: "", quantity: "1", unitPrice: "0" }]);
  }

  function removeLine(key: string) {
    setLineItems((prev) => prev.filter((line) => line.key !== key));
  }

  async function handleSaveFields() {
    setPending(true);
    try {
      const result = await updateSupplierInvoiceFieldsAction(invoiceId, {
        invoiceNumber: invoiceNumber.trim() || null,
        supplierId: supplierId ? Number(supplierId) : null,
        lineItems: lineItems
          .filter((line) => line.description.trim() !== "")
          .map((line) => ({
            description: line.description.trim(),
            quantity: Number(line.quantity) || 0,
            unitPrice: Number(line.unitPrice) || 0,
          })),
      });
      if (result.error) {
        showToast(result.error, "error");
        return;
      }
      showToast("Faktura opdateret");
      await load();
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  async function handleApprove() {
    setPending(true);
    try {
      const result = await approveSupplierInvoiceAction(invoiceId);
      if (result.error) {
        showToast(result.error, "error");
        return;
      }
      showToast("Faktura godkendt");
      router.refresh();
      onClose();
    } finally {
      setPending(false);
    }
  }

  async function handleReject() {
    setPending(true);
    try {
      const result = await rejectSupplierInvoiceAction(invoiceId);
      if (result.error) {
        showToast(result.error, "error");
        return;
      }
      showToast("Faktura afvist");
      router.refresh();
      onClose();
    } finally {
      setPending(false);
    }
  }

  const editable = invoice?.status === "pending_review";
  const editedTotal = lineItems.reduce((sum, line) => sum + (Number(line.quantity) || 0) * (Number(line.unitPrice) || 0), 0);

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4" onClick={onClose}>
      <div
        className="bg-surface-container-lowest rounded-xl p-container-padding w-full max-w-lg space-y-4 max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="font-headline-md text-headline-md text-on-surface">Faktura</h3>
          <a href={invoice?.blobUrl} target="_blank" rel="noopener noreferrer" className="font-label-md text-label-md text-primary">
            Åbn PDF
          </a>
        </div>

        {loading && <p className="font-body-md text-body-md text-on-surface-variant">Henter…</p>}

        {!loading && invoice && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-1.5">
              {invoice.extractionFailed && <Badge variant="error">Kunne ikke læses automatisk</Badge>}
              {invoice.mismatchFlag && <Badge variant="error">Beløb matcher ikke indkøbsordren</Badge>}
              {invoice.duplicateOfId !== null && <Badge variant="error">Mulig dublet af faktura #{invoice.duplicateOfId}</Badge>}
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Leverandør</label>
                <select
                  value={supplierId}
                  onChange={(e) => setSupplierId(e.target.value)}
                  disabled={!editable}
                  className="w-full rounded-lg border border-outline-variant bg-surface px-3 py-2 font-body-md text-body-md text-on-surface"
                >
                  <option value="">Ingen</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Fakturanummer</label>
                <Input value={invoiceNumber} onChange={(e) => setInvoiceNumber(e.target.value)} disabled={!editable} />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="font-label-md text-label-md text-on-surface-variant">Linjer</label>
                {editable && (
                  <Button type="button" variant="secondary" onClick={addLine}>
                    Tilføj linje
                  </Button>
                )}
              </div>

              {editable ? (
                <div className="space-y-2">
                  {lineItems.length === 0 && (
                    <p className="font-body-md text-body-md text-on-surface-variant">Ingen linjer endnu.</p>
                  )}
                  {lineItems.map((line) => (
                    <div key={line.key} className="flex items-center gap-2">
                      <Input
                        value={line.description}
                        onChange={(e) => updateLine(line.key, "description", e.target.value)}
                        placeholder="Beskrivelse"
                        className="flex-1"
                      />
                      <Input
                        type="number"
                        value={line.quantity}
                        onChange={(e) => updateLine(line.key, "quantity", e.target.value)}
                        className="w-20"
                        aria-label="Antal"
                      />
                      <Input
                        type="number"
                        step="0.01"
                        value={line.unitPrice}
                        onChange={(e) => updateLine(line.key, "unitPrice", e.target.value)}
                        className="w-24"
                        aria-label="Pris pr. stk."
                      />
                      <Button type="button" variant="danger" onClick={() => removeLine(line.key)} aria-label="Fjern linje">
                        <span className="material-symbols-outlined text-[18px]">delete</span>
                      </Button>
                    </div>
                  ))}
                  <div className="flex items-center justify-between pt-1">
                    <Button type="button" variant="secondary" onClick={handleSaveFields} disabled={pending}>
                      Gem rettelser
                    </Button>
                    <p className="font-body-md text-body-md text-on-surface">I alt: {formatPrice(editedTotal)} kr.</p>
                  </div>
                </div>
              ) : (
                <div className="bg-surface-container rounded-xl border border-surface-variant divide-y divide-surface-variant">
                  {invoice.lineItems.length === 0 ? (
                    <p className="p-4 font-body-md text-body-md text-on-surface-variant">Ingen linjer udtrukket.</p>
                  ) : (
                    invoice.lineItems.map((item) => (
                      <div key={item.id} className="flex items-center gap-3 p-3">
                        <div className="flex-1 min-w-0">
                          <p className="font-body-md text-body-md text-on-surface">{item.description}</p>
                          <p className="font-label-md text-label-md text-on-surface-variant">
                            {item.quantity} &times; {formatPrice(item.unitPrice)} kr.
                          </p>
                        </div>
                        <p className="font-body-md text-body-md text-on-surface font-medium">{formatPrice(item.lineTotal)} kr.</p>
                      </div>
                    ))
                  )}
                  <div className="p-3 flex justify-end">
                    <p className="font-title-lg text-title-lg text-on-surface">
                      I alt: {invoice.extractedTotal !== null ? `${formatPrice(invoice.extractedTotal)} kr.` : "–"}
                    </p>
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={onClose}>
                Luk
              </Button>
              {invoice.status === "pending_review" && (
                <>
                  <Button type="button" variant="danger" onClick={handleReject} disabled={pending}>
                    Afvis
                  </Button>
                  <Button type="button" onClick={handleApprove} disabled={pending}>
                    Godkend
                  </Button>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
