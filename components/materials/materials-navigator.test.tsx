import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { MaterialsNavigator } from "./materials-navigator";
import { ToastProvider } from "@/components/ui/toast";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/app/(owner)/materialer/actions", () => ({
  createSupplierAction: vi.fn(),
  updateSupplierAction: vi.fn(),
  deleteSupplierAction: vi.fn(),
  createCatalogItemAction: vi.fn(),
  deleteCatalogItemAction: vi.fn(),
  listCatalogItemsForSupplierAction: vi.fn().mockResolvedValue({ items: [] }),
  importCatalogAction: vi.fn(),
  autoDraftPurchaseOrdersAction: vi.fn(),
  advancePurchaseOrderStatusAction: vi.fn(),
  getPurchaseOrderAction: vi.fn().mockResolvedValue({ purchaseOrder: { id: 1, status: "draft", lineItems: [] } }),
}));
vi.mock("@/app/(owner)/materialer/invoice-actions", () => ({
  uploadSupplierInvoiceAction: vi.fn(),
  updateSupplierInvoiceFieldsAction: vi.fn(),
  approveSupplierInvoiceAction: vi.fn(),
  rejectSupplierInvoiceAction: vi.fn(),
  batchApproveSupplierInvoicesAction: vi.fn(),
  getSupplierInvoiceAction: vi.fn().mockResolvedValue({ invoice: { id: 1, status: "pending_review", lineItems: [] } }),
}));

const baseProps = {
  suppliers: [{ id: 1, name: "Stark Trælast", contactEmail: null, contactPhone: null, discountPercent: 0, notes: null }],
  purchaseOrders: [],
  projects: [],
  invoices: [],
  anmodninger: <div>Anmodninger-indhold</div>,
};

describe("MaterialsNavigator", () => {
  beforeEach(() => {
    cleanup();
  });

  it("marks Anmodninger as active by default", () => {
    render(
      <ToastProvider>
        <MaterialsNavigator {...baseProps} />
      </ToastProvider>
    );
    const button = screen.getByRole("button", { name: /Anmodninger/ });
    expect(button).toHaveAttribute("aria-current", "true");
    expect(screen.getByText("Anmodninger-indhold")).toBeInTheDocument();
  });

  it("switches to Leverandører and shows the supplier list", () => {
    render(
      <ToastProvider>
        <MaterialsNavigator {...baseProps} />
      </ToastProvider>
    );
    fireEvent.click(screen.getByRole("button", { name: /Leverandører/ }));

    expect(screen.getByRole("button", { name: /Leverandører/ })).toHaveAttribute("aria-current", "true");
    expect(screen.getByText("Stark Trælast")).toBeInTheDocument();
  });

  it("switches to Katalog section", () => {
    render(
      <ToastProvider>
        <MaterialsNavigator {...baseProps} />
      </ToastProvider>
    );
    fireEvent.click(screen.getByRole("button", { name: /Katalog/ }));
    expect(screen.getByRole("button", { name: /Katalog/ })).toHaveAttribute("aria-current", "true");
  });

  it("switches to Indkøbsordrer section", () => {
    render(
      <ToastProvider>
        <MaterialsNavigator {...baseProps} />
      </ToastProvider>
    );
    fireEvent.click(screen.getByRole("button", { name: /Indkøbsordrer/ }));
    expect(screen.getByRole("button", { name: /Indkøbsordrer/ })).toHaveAttribute("aria-current", "true");
    expect(screen.getByText("Ingen indkøbsordrer endnu.")).toBeInTheDocument();
  });

  it("switches to Fakturaer section", () => {
    render(
      <ToastProvider>
        <MaterialsNavigator {...baseProps} />
      </ToastProvider>
    );
    fireEvent.click(screen.getByRole("button", { name: /Fakturaer/ }));
    expect(screen.getByRole("button", { name: /Fakturaer/ })).toHaveAttribute("aria-current", "true");
    expect(screen.getByText("Ingen fakturaer endnu.")).toBeInTheDocument();
  });
});
