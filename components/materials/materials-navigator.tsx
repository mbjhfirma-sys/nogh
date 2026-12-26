"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { SupplierList } from "./supplier-list";
import { CatalogBrowser } from "./catalog-browser";
import { PurchaseOrderList } from "./purchase-order-list";
import { InvoiceReviewQueue } from "./invoice-review-queue";

type Section = "anmodninger" | "leverandorer" | "katalog" | "indkobsordrer" | "fakturaer";

const SECTIONS: { key: Section; label: string; icon: string }[] = [
  { key: "anmodninger", label: "Anmodninger", icon: "inventory_2" },
  { key: "leverandorer", label: "Leverandører", icon: "local_shipping" },
  { key: "katalog", label: "Katalog", icon: "menu_book" },
  { key: "indkobsordrer", label: "Indkøbsordrer", icon: "receipt_long" },
  { key: "fakturaer", label: "Fakturaer", icon: "request_quote" },
];

interface Supplier {
  id: number;
  name: string;
  contactEmail: string | null;
  contactPhone: string | null;
  discountPercent: number;
  notes: string | null;
}

interface PurchaseOrder {
  id: number;
  status: "draft" | "sent" | "confirmed" | "received";
  supplierId: number;
}

interface Project {
  id: number;
  name: string;
}

interface SupplierInvoiceSummary {
  id: number;
  filename: string;
  status: "pending_review" | "approved" | "rejected";
  supplierId: number | null;
  invoiceNumber: string | null;
  extractedTotal: number | null;
  mismatchFlag: boolean;
  duplicateOfId: number | null;
  extractionFailed: boolean;
  createdAt: Date;
}

export function MaterialsNavigator({
  suppliers,
  purchaseOrders,
  projects,
  invoices,
  anmodninger,
}: {
  suppliers: Supplier[];
  purchaseOrders: PurchaseOrder[];
  projects: Project[];
  invoices: SupplierInvoiceSummary[];
  anmodninger: ReactNode;
}) {
  const [active, setActive] = useState<Section>("anmodninger");

  const navListRef = useRef<HTMLDivElement>(null);
  const pillRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const container = navListRef.current;
    const pill = pillRef.current;
    if (!container || !pill) return;
    const activeEl = container.querySelector<HTMLElement>('[aria-current="true"]');
    if (!activeEl) return;
    const containerRect = container.getBoundingClientRect();
    const activeRect = activeEl.getBoundingClientRect();
    pill.style.transform = `translateY(${activeRect.top - containerRect.top}px)`;
    pill.style.height = `${activeRect.height}px`;
    pill.style.opacity = "1";
  }, [active]);

  return (
    <div className="flex flex-col lg:flex-row gap-gutter items-start">
      <Card className="w-full lg:w-fit lg:shrink-0 p-2">
        <div ref={navListRef} className="relative flex flex-row lg:flex-col gap-0.5 overflow-x-auto">
          <div
            ref={pillRef}
            style={{ opacity: 0 }}
            className="absolute left-0 right-0 rounded-[10px] bg-surface-container-low -z-10 transition-[transform,height] duration-300"
          />
          {SECTIONS.map((section) => (
            <button
              key={section.key}
              type="button"
              onClick={() => setActive(section.key)}
              aria-current={active === section.key ? "true" : undefined}
              className={
                active === section.key
                  ? "flex items-center gap-2.5 px-3 py-2.5 rounded-[10px] text-primary font-body-md text-body-md font-bold text-left shrink-0 whitespace-nowrap"
                  : "flex items-center gap-2.5 px-3 py-2.5 rounded-[10px] text-on-surface-variant font-body-md text-body-md font-medium text-left hover:text-primary transition-colors shrink-0 whitespace-nowrap"
              }
            >
              <span className={`material-symbols-outlined ${active === section.key ? "icon-fill" : ""}`}>{section.icon}</span>
              {section.label}
            </button>
          ))}
        </div>
      </Card>

      <div key={active} className="flex-1 w-full animate-nh-rise">
        {active === "anmodninger" && anmodninger}
        {active === "leverandorer" && <SupplierList suppliers={suppliers} />}
        {active === "katalog" && <CatalogBrowser suppliers={suppliers} />}
        {active === "indkobsordrer" && (
          <PurchaseOrderList purchaseOrders={purchaseOrders} suppliers={suppliers} projects={projects} />
        )}
        {active === "fakturaer" && <InvoiceReviewQueue invoices={invoices} suppliers={suppliers} />}
      </div>
    </div>
  );
}
