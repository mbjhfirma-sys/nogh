"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/components/ui/toast";
import { approveSupplierInvoiceAction, rejectSupplierInvoiceAction, batchApproveSupplierInvoicesAction } from "@/app/(owner)/materialer/invoice-actions";
import { InvoiceUploadDialog } from "./invoice-upload-dialog";
import { InvoiceDetailDialog } from "./invoice-detail-dialog";
import { formatRelativeCopenhagen } from "@/lib/time";

type Status = "pending_review" | "approved" | "rejected";

const STATUS_LABEL: Record<Status, string> = {
  pending_review: "Afventer gennemgang",
  approved: "Godkendt",
  rejected: "Afvist",
};
const STATUS_BADGE_VARIANT: Record<Status, "primary" | "success" | "neutral"> = {
  pending_review: "primary",
  approved: "success",
  rejected: "neutral",
};

interface SupplierInvoiceSummary {
  id: number;
  filename: string;
  status: Status;
  supplierId: number | null;
  invoiceNumber: string | null;
  extractedTotal: number | null;
  mismatchFlag: boolean;
  duplicateOfId: number | null;
  extractionFailed: boolean;
  createdAt: Date;
}

interface Supplier {
  id: number;
  name: string;
}

function formatPrice(price: number): string {
  return price.toLocaleString("da-DK", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function InvoiceReviewQueue({ invoices, suppliers }: { invoices: SupplierInvoiceSummary[]; suppliers: Supplier[] }) {
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [detailId, setDetailId] = useState<number | null>(null);
  const [batchPending, setBatchPending] = useState(false);
  const router = useRouter();
  const { showToast } = useToast();

  function supplierName(id: number | null): string | null {
    if (id === null) return null;
    return suppliers.find((s) => s.id === id)?.name ?? `Leverandør #${id}`;
  }

  function toggle(id: number) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleBatchApprove() {
    if (selected.size === 0) return;
    setBatchPending(true);
    try {
      const result = await batchApproveSupplierInvoicesAction([...selected]);
      if (result.failures.length > 0) {
        showToast(`${result.approved} godkendt, ${result.failures.length} fejlede`, "error");
      } else {
        showToast(`${result.approved} faktura${result.approved === 1 ? "" : "er"} godkendt`);
      }
      setSelected(new Set());
      router.refresh();
    } finally {
      setBatchPending(false);
    }
  }

  async function handleApprove(id: number) {
    const result = await approveSupplierInvoiceAction(id);
    if (result.error) {
      showToast(result.error, "error");
      return;
    }
    showToast("Faktura godkendt");
    router.refresh();
  }

  async function handleReject(id: number) {
    const result = await rejectSupplierInvoiceAction(id);
    if (result.error) {
      showToast(result.error, "error");
      return;
    }
    showToast("Faktura afvist");
    router.refresh();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <InvoiceUploadDialog />
        {selected.size > 0 && (
          <Button type="button" onClick={handleBatchApprove} disabled={batchPending}>
            {batchPending ? "Godkender…" : `Godkend valgte (${selected.size})`}
          </Button>
        )}
      </div>

      {invoices.length === 0 ? (
        <p className="font-body-md text-body-md text-on-surface-variant">Ingen fakturaer endnu.</p>
      ) : (
        <div className="bg-surface-container-lowest rounded-xl border border-surface-variant divide-y divide-surface-variant">
          {invoices.map((invoice) => (
            <div key={invoice.id} className="flex items-center gap-3 p-4">
              {invoice.status === "pending_review" && (
                <input
                  type="checkbox"
                  checked={selected.has(invoice.id)}
                  onChange={() => toggle(invoice.id)}
                  className="h-4 w-4 shrink-0"
                  aria-label={`Vælg ${invoice.filename}`}
                />
              )}
              <button type="button" onClick={() => setDetailId(invoice.id)} className="flex-1 min-w-0 text-left">
                <p className="font-body-md text-body-md text-on-surface font-medium truncate">
                  {supplierName(invoice.supplierId) ?? invoice.filename}
                  {invoice.invoiceNumber && <span className="text-on-surface-variant"> &middot; {invoice.invoiceNumber}</span>}
                </p>
                <p className="font-label-md text-label-md text-on-surface-variant">
                  {invoice.extractedTotal !== null ? `${formatPrice(invoice.extractedTotal)} kr.` : "Intet beløb udtrukket"}
                  {" \u00b7 "}
                  {formatRelativeCopenhagen(invoice.createdAt)}
                </p>
              </button>
              <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
                {invoice.extractionFailed && <Badge variant="error">Kunne ikke læses</Badge>}
                {invoice.mismatchFlag && <Badge variant="error">Uoverensstemmelse</Badge>}
                {invoice.duplicateOfId !== null && <Badge variant="error">Dublet</Badge>}
                <Badge variant={STATUS_BADGE_VARIANT[invoice.status]}>{STATUS_LABEL[invoice.status]}</Badge>
              </div>
              {invoice.status === "pending_review" && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <Button type="button" variant="secondary" onClick={() => handleApprove(invoice.id)}>
                    Godkend
                  </Button>
                  <Button type="button" variant="danger" onClick={() => handleReject(invoice.id)}>
                    Afvis
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {detailId !== null && <InvoiceDetailDialog invoiceId={detailId} suppliers={suppliers} onClose={() => setDetailId(null)} />}
    </div>
  );
}
