import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/realtime", () => ({ notifyChange: vi.fn() }));
vi.mock("@/lib/data/session", () => ({
  requireOwnerSession: vi.fn().mockResolvedValue({ user: { id: 1, role: "owner", organizationId: 1 } }),
}));
vi.mock("@/lib/data/materials", () => ({
  decideMaterialRequest: vi.fn(),
  deleteMaterialRequest: vi.fn(),
  markMaterialRequestFulfilled: vi.fn(),
  requestMaterial: vi.fn(),
  updateMaterialRequest: vi.fn(),
}));
vi.mock("@/lib/data/suppliers", () => ({
  createSupplier: vi.fn(),
  updateSupplier: vi.fn(),
  deleteSupplier: vi.fn(),
}));
vi.mock("@/lib/data/catalog", () => ({
  createCatalogItem: vi.fn(),
  deleteCatalogItem: vi.fn(),
  listCatalogItemsForSupplier: vi.fn(),
  findBestPriceAcrossSuppliers: vi.fn(),
}));
vi.mock("@/lib/data/catalog-import", () => ({
  parseCatalogCsv: vi.fn(),
  bulkImportCatalogItems: vi.fn(),
}));
vi.mock("@/lib/data/purchase-orders", () => ({
  autoDraftPurchaseOrders: vi.fn(),
  advancePurchaseOrderStatus: vi.fn(),
  getPurchaseOrder: vi.fn(),
}));

import {
  createSupplierAction,
  updateSupplierAction,
  deleteSupplierAction,
  createCatalogItemAction,
  deleteCatalogItemAction,
  listCatalogItemsForSupplierAction,
  importCatalogAction,
  autoDraftPurchaseOrdersAction,
  advancePurchaseOrderStatusAction,
  getPurchaseOrderAction,
  searchCatalogBestPriceAction,
} from "./actions";
import { createSupplier, updateSupplier, deleteSupplier } from "@/lib/data/suppliers";
import {
  createCatalogItem,
  deleteCatalogItem,
  listCatalogItemsForSupplier,
  findBestPriceAcrossSuppliers,
} from "@/lib/data/catalog";
import { parseCatalogCsv, bulkImportCatalogItems } from "@/lib/data/catalog-import";
import { autoDraftPurchaseOrders, advancePurchaseOrderStatus, getPurchaseOrder } from "@/lib/data/purchase-orders";

beforeEach(() => {
  vi.clearAllMocks();
});

function formData(fields: Record<string, string>) {
  const fd = new FormData();
  for (const [key, value] of Object.entries(fields)) fd.set(key, value);
  return fd;
}

describe("createSupplierAction", () => {
  it("creates a supplier from form fields", async () => {
    vi.mocked(createSupplier).mockResolvedValue({ id: 1 } as never);
    const result = await createSupplierAction(formData({ name: "Stark Trælast", discountPercent: "5" }));
    expect(result.error).toBeUndefined();
    expect(createSupplier).toHaveBeenCalledWith(expect.anything(), {
      name: "Stark Trælast",
      contactEmail: undefined,
      contactPhone: undefined,
      discountPercent: 5,
      notes: undefined,
    });
  });

  it("returns an error when the data layer rejects", async () => {
    vi.mocked(createSupplier).mockRejectedValue(new Error("Navn er påkrævet"));
    const result = await createSupplierAction(formData({ name: "" }));
    expect(result.error).toBe("Navn er påkrævet");
  });
});

describe("updateSupplierAction", () => {
  it("updates a supplier from form fields", async () => {
    vi.mocked(updateSupplier).mockResolvedValue({ id: 1 } as never);
    const result = await updateSupplierAction(1, formData({ name: "Renamed", discountPercent: "10" }));
    expect(result.error).toBeUndefined();
    expect(updateSupplier).toHaveBeenCalledWith(expect.anything(), 1, {
      name: "Renamed",
      contactEmail: undefined,
      contactPhone: undefined,
      discountPercent: 10,
      notes: undefined,
    });
  });
});

describe("deleteSupplierAction", () => {
  it("deletes a supplier", async () => {
    vi.mocked(deleteSupplier).mockResolvedValue(undefined);
    const result = await deleteSupplierAction(1);
    expect(result.error).toBeUndefined();
    expect(deleteSupplier).toHaveBeenCalledWith(expect.anything(), 1);
  });

  it("returns an error when the supplier has purchase orders", async () => {
    vi.mocked(deleteSupplier).mockRejectedValue(new Error("Kan ikke slette en leverandør med indkøbsordrer"));
    const result = await deleteSupplierAction(1);
    expect(result.error).toBe("Kan ikke slette en leverandør med indkøbsordrer");
  });
});

describe("createCatalogItemAction", () => {
  it("creates a catalog item under a supplier", async () => {
    vi.mocked(createCatalogItem).mockResolvedValue({ id: 1 } as never);
    const result = await createCatalogItemAction(1, formData({ name: "Skrue 4x40", unitPrice: "0.5" }));
    expect(result.error).toBeUndefined();
    expect(createCatalogItem).toHaveBeenCalledWith(expect.anything(), {
      supplierId: 1,
      name: "Skrue 4x40",
      sku: undefined,
      unit: undefined,
      unitPrice: 0.5,
    });
  });

  it("returns an error for a missing or non-numeric price", async () => {
    const result = await createCatalogItemAction(1, formData({ name: "X", unitPrice: "abc" }));
    expect(result.error).toBe("Pris er påkrævet og skal være et tal");
  });
});

describe("deleteCatalogItemAction", () => {
  it("deletes a catalog item", async () => {
    vi.mocked(deleteCatalogItem).mockResolvedValue(undefined);
    const result = await deleteCatalogItemAction(1);
    expect(result.error).toBeUndefined();
  });
});

describe("listCatalogItemsForSupplierAction", () => {
  it("lists catalog items for a supplier", async () => {
    vi.mocked(listCatalogItemsForSupplier).mockResolvedValue([{ id: 1 }] as never);
    const result = await listCatalogItemsForSupplierAction(1);
    expect(result.items).toEqual([{ id: 1 }]);
  });
});

describe("searchCatalogBestPriceAction", () => {
  it("returns matches from findBestPriceAcrossSuppliers", async () => {
    vi.mocked(findBestPriceAcrossSuppliers).mockResolvedValue([
      { supplierId: 1, supplierName: "Stark Trælast", catalogItemId: 5, itemName: "Skrue 4x40", rawPrice: 1, effectivePrice: 1 },
    ]);
    const result = await searchCatalogBestPriceAction("Skrue 4x40");
    expect(result.matches).toHaveLength(1);
  });

  it("returns an error when the data layer rejects", async () => {
    vi.mocked(findBestPriceAcrossSuppliers).mockRejectedValue(new Error("Not authorized"));
    const result = await searchCatalogBestPriceAction("X");
    expect(result.error).toBe("Not authorized");
  });
});

describe("importCatalogAction", () => {
  function fileFormData(content: string, name = "katalog.csv") {
    const fd = new FormData();
    fd.set("file", new File([content], name, { type: "text/csv" }));
    return fd;
  }

  it("rejects when no file is given", async () => {
    const result = await importCatalogAction(1, new FormData());
    expect(result.error).toBe("Vælg en CSV-fil");
  });

  it("parses the file and reports created/failures on success", async () => {
    vi.mocked(parseCatalogCsv).mockReturnValue([{ name: "Skrue 4x40", unitPrice: 0.5 }]);
    vi.mocked(bulkImportCatalogItems).mockResolvedValue({ created: 1, failures: [] });
    const result = await importCatalogAction(1, fileFormData("name,unitPrice\nSkrue 4x40,0.5"));
    expect(result.created).toBe(1);
    expect(result.failures).toEqual([]);
  });

  it("returns an error if reading the file throws", async () => {
    vi.mocked(parseCatalogCsv).mockImplementation(() => {
      throw new Error("Ugyldig CSV");
    });
    const result = await importCatalogAction(1, fileFormData("not a csv"));
    expect(result.error).toBe("Ugyldig CSV");
  });
});

describe("autoDraftPurchaseOrdersAction", () => {
  it("returns ordersCreated and unmatched from autoDraftPurchaseOrders", async () => {
    vi.mocked(autoDraftPurchaseOrders).mockResolvedValue({
      ordersCreated: [{ id: 1 }] as never,
      unmatched: [{ requestId: 2, item: "Ukendt" }],
    });
    const result = await autoDraftPurchaseOrdersAction(10);
    expect(result.ordersCreated).toHaveLength(1);
    expect(result.unmatched).toEqual([{ requestId: 2, item: "Ukendt" }]);
  });

  it("returns an error when the data layer rejects", async () => {
    vi.mocked(autoDraftPurchaseOrders).mockRejectedValue(new Error("Not authorized"));
    const result = await autoDraftPurchaseOrdersAction(10);
    expect(result.error).toBe("Not authorized");
  });
});

describe("getPurchaseOrderAction", () => {
  it("returns the purchase order with its line items", async () => {
    vi.mocked(getPurchaseOrder).mockResolvedValue({ id: 1, lineItems: [] } as never);
    const result = await getPurchaseOrderAction(1);
    expect(result.purchaseOrder).toEqual({ id: 1, lineItems: [] });
  });

  it("returns an error when not found", async () => {
    vi.mocked(getPurchaseOrder).mockRejectedValue(new Error("Not authorized"));
    const result = await getPurchaseOrderAction(1);
    expect(result.error).toBe("Not authorized");
  });
});

describe("advancePurchaseOrderStatusAction", () => {
  it("advances a purchase order's status", async () => {
    vi.mocked(advancePurchaseOrderStatus).mockResolvedValue({ id: 1, status: "sent" } as never);
    const result = await advancePurchaseOrderStatusAction(1, "sent");
    expect(result.error).toBeUndefined();
    expect(advancePurchaseOrderStatus).toHaveBeenCalledWith(expect.anything(), 1, "sent");
  });

  it("returns an error when skipping a status", async () => {
    vi.mocked(advancePurchaseOrderStatus).mockRejectedValue(new Error("Kan ikke springe status over"));
    const result = await advancePurchaseOrderStatusAction(1, "confirmed");
    expect(result.error).toBe("Kan ikke springe status over");
  });
});
