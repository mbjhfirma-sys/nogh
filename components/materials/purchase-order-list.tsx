"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/components/ui/toast";
import { autoDraftPurchaseOrdersAction } from "@/app/(owner)/materialer/actions";
import { PurchaseOrderDetail } from "./purchase-order-detail";

type Status = "draft" | "sent" | "confirmed" | "received";

const STATUS_LABEL: Record<Status, string> = {
  draft: "Kladde",
  sent: "Sendt",
  confirmed: "Bekræftet",
  received: "Modtaget",
};
const STATUS_BADGE_VARIANT: Record<Status, "neutral" | "primary" | "success"> = {
  draft: "neutral",
  sent: "primary",
  confirmed: "primary",
  received: "success",
};

interface PurchaseOrder {
  id: number;
  status: Status;
  supplierId: number;
}

interface Supplier {
  id: number;
  name: string;
}

interface Project {
  id: number;
  name: string;
}

export function PurchaseOrderList({
  purchaseOrders,
  suppliers,
  projects,
}: {
  purchaseOrders: PurchaseOrder[];
  suppliers: Supplier[];
  projects: Project[];
}) {
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [projectId, setProjectId] = useState<number | null>(projects[0]?.id ?? null);
  const [pending, setPending] = useState(false);
  const [unmatched, setUnmatched] = useState<{ requestId: number; item: string }[] | null>(null);
  const router = useRouter();
  const { showToast } = useToast();

  function supplierName(supplierId: number): string {
    return suppliers.find((s) => s.id === supplierId)?.name ?? `Leverandør #${supplierId}`;
  }

  async function handleAutoDraft() {
    if (projectId === null) return;
    setPending(true);
    setUnmatched(null);
    try {
      const result = await autoDraftPurchaseOrdersAction(projectId);
      if (result.error) {
        showToast(result.error, "error");
        return;
      }
      const created = result.ordersCreated?.length ?? 0;
      setUnmatched(result.unmatched ?? []);
      showToast(`${created} indkøbsordre${created === 1 ? "" : "r"} oprettet`);
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-4">
      {projects.length > 0 && (
        <div className="bg-surface-container-lowest border border-surface-variant rounded-xl p-4 flex flex-wrap items-center gap-2">
          <select
            value={projectId ?? ""}
            onChange={(e) => setProjectId(Number(e.target.value))}
            className="rounded-lg border border-outline-variant bg-surface px-3 py-2 font-body-md text-body-md text-on-surface"
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <Button type="button" onClick={handleAutoDraft} disabled={pending || projectId === null}>
            {pending ? "Opretter…" : "Opret indkøbsordrer automatisk"}
          </Button>
        </div>
      )}

      {unmatched && unmatched.length > 0 && (
        <div className="rounded-[10px] border border-error/40 bg-error-container/40 px-4 py-3 space-y-1">
          <p className="font-label-md text-label-md text-on-surface">
            {unmatched.length} anmodning{unmatched.length === 1 ? "" : "er"} kunne ikke matches til en vare i kataloget:
          </p>
          <ul className="font-body-md text-body-md text-on-surface-variant list-disc list-inside">
            {unmatched.map((u) => (
              <li key={u.requestId}>{u.item}</li>
            ))}
          </ul>
        </div>
      )}

      {purchaseOrders.length === 0 ? (
        <p className="font-body-md text-body-md text-on-surface-variant">Ingen indkøbsordrer endnu.</p>
      ) : (
        <div className="bg-surface-container-lowest rounded-xl border border-surface-variant divide-y divide-surface-variant">
          {purchaseOrders.map((po) => (
            <button
              key={po.id}
              type="button"
              onClick={() => setSelectedId(selectedId === po.id ? null : po.id)}
              aria-current={selectedId === po.id ? "true" : undefined}
              className="w-full flex items-center gap-3 p-4 text-left hover:bg-surface-container transition-colors"
            >
              <div className="flex-1 min-w-0">
                <p className="font-body-md text-body-md text-on-surface font-medium">Ordre #{po.id} · {supplierName(po.supplierId)}</p>
              </div>
              <Badge variant={STATUS_BADGE_VARIANT[po.status]}>{STATUS_LABEL[po.status]}</Badge>
            </button>
          ))}
        </div>
      )}

      {selectedId !== null && (
        <div className="bg-surface-container-lowest rounded-xl border border-surface-variant p-4">
          <PurchaseOrderDetail purchaseOrderId={selectedId} />
        </div>
      )}
    </div>
  );
}
