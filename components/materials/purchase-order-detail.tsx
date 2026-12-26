"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/components/ui/toast";
import { getPurchaseOrderAction, advancePurchaseOrderStatusAction } from "@/app/(owner)/materialer/actions";

type Status = "draft" | "sent" | "confirmed" | "received";

const NEXT_STATUS: Record<Status, "sent" | "confirmed" | "received" | null> = {
  draft: "sent",
  sent: "confirmed",
  confirmed: "received",
  received: null,
};

const STATUS_LABEL: Record<Status, string> = {
  draft: "Kladde",
  sent: "Sendt",
  confirmed: "Bekræftet",
  received: "Modtaget",
};

interface LineItem {
  id: number;
  description: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

interface PurchaseOrderWithLines {
  id: number;
  status: Status;
  lineItems: LineItem[];
}

function formatPrice(price: number): string {
  return price.toLocaleString("da-DK", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function PurchaseOrderDetail({ purchaseOrderId }: { purchaseOrderId: number }) {
  const [order, setOrder] = useState<PurchaseOrderWithLines | null>(null);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const router = useRouter();
  const { showToast } = useToast();

  async function load() {
    setLoading(true);
    try {
      const result = await getPurchaseOrderAction(purchaseOrderId);
      if (result.purchaseOrder) setOrder(result.purchaseOrder as PurchaseOrderWithLines);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [purchaseOrderId]);

  async function handleAdvance() {
    if (!order) return;
    const next = NEXT_STATUS[order.status];
    if (!next) return;
    setPending(true);
    try {
      const result = await advancePurchaseOrderStatusAction(order.id, next);
      if (result.error) {
        showToast(result.error, "error");
      } else {
        showToast(`Status opdateret til ${STATUS_LABEL[next]}`);
        await load();
        router.refresh();
      }
    } finally {
      setPending(false);
    }
  }

  if (loading) return <p className="font-body-md text-body-md text-on-surface-variant">Henter…</p>;
  if (!order) return <p className="font-body-md text-body-md text-error">Kunne ikke hente indkøbsordren</p>;

  const total = order.lineItems.reduce((sum, item) => sum + item.lineTotal, 0);
  const next = NEXT_STATUS[order.status];

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <Badge>{STATUS_LABEL[order.status]}</Badge>
        {next && (
          <Button type="button" onClick={handleAdvance} disabled={pending}>
            {pending ? "Opdaterer…" : `Fremad: ${STATUS_LABEL[next]}`}
          </Button>
        )}
      </div>
      <div className="bg-surface-container-lowest rounded-xl border border-surface-variant divide-y divide-surface-variant">
        {order.lineItems.map((item) => (
          <div key={item.id} className="flex items-center gap-3 p-4">
            <div className="flex-1 min-w-0">
              <p className="font-body-md text-body-md text-on-surface">{item.description}</p>
              <p className="font-label-md text-label-md text-on-surface-variant">
                {item.quantity} &times; {formatPrice(item.unitPrice)} kr.
              </p>
            </div>
            <p className="font-body-md text-body-md text-on-surface font-medium">{formatPrice(item.lineTotal)} kr.</p>
          </div>
        ))}
      </div>
      <div className="flex justify-end">
        <p className="font-title-lg text-title-lg text-on-surface">I alt: {formatPrice(total)} kr.</p>
      </div>
    </div>
  );
}
