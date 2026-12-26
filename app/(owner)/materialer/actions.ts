"use server";

import { revalidatePath } from "next/cache";
import { requireOwnerSession } from "@/lib/data/session";
import {
  decideMaterialRequest,
  deleteMaterialRequest,
  markMaterialRequestFulfilled,
  requestMaterial,
  updateMaterialRequest,
} from "@/lib/data/materials";
import { createSupplier, updateSupplier, deleteSupplier } from "@/lib/data/suppliers";
import {
  createCatalogItem,
  deleteCatalogItem,
  listCatalogItemsForSupplier,
  findBestPriceAcrossSuppliers,
} from "@/lib/data/catalog";
import { parseCatalogCsv, bulkImportCatalogItems } from "@/lib/data/catalog-import";
import { autoDraftPurchaseOrders, advancePurchaseOrderStatus, getPurchaseOrder } from "@/lib/data/purchase-orders";
import { notifyChange } from "@/lib/realtime";

export type MaterialerActionResult = { error?: string };

function supplierFieldsFromForm(formData: FormData) {
  return {
    name: String(formData.get("name") ?? "").trim(),
    contactEmail: (formData.get("contactEmail") as string)?.trim() || undefined,
    contactPhone: (formData.get("contactPhone") as string)?.trim() || undefined,
    discountPercent: formData.get("discountPercent") ? Number(formData.get("discountPercent")) : undefined,
    notes: (formData.get("notes") as string)?.trim() || undefined,
  };
}

export async function createSupplierAction(formData: FormData): Promise<MaterialerActionResult> {
  const session = await requireOwnerSession();
  try {
    await createSupplier(session, supplierFieldsFromForm(formData));
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke oprette leverandør" };
  }
  revalidatePath("/materialer");
  notifyChange();
  return {};
}

export async function updateSupplierAction(id: number, formData: FormData): Promise<MaterialerActionResult> {
  const session = await requireOwnerSession();
  try {
    await updateSupplier(session, id, supplierFieldsFromForm(formData));
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke opdatere leverandør" };
  }
  revalidatePath("/materialer");
  notifyChange();
  return {};
}

export async function deleteSupplierAction(id: number): Promise<MaterialerActionResult> {
  const session = await requireOwnerSession();
  try {
    await deleteSupplier(session, id);
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke slette leverandør" };
  }
  revalidatePath("/materialer");
  notifyChange();
  return {};
}

export type CreateCatalogItemResult = MaterialerActionResult;

export async function createCatalogItemAction(supplierId: number, formData: FormData): Promise<CreateCatalogItemResult> {
  const name = String(formData.get("name") ?? "").trim();
  const unitPriceText = String(formData.get("unitPrice") ?? "").trim();
  const unitPrice = Number(unitPriceText);
  if (!unitPriceText || Number.isNaN(unitPrice)) {
    return { error: "Pris er påkrævet og skal være et tal" };
  }

  const session = await requireOwnerSession();
  try {
    await createCatalogItem(session, {
      supplierId,
      name,
      sku: (formData.get("sku") as string)?.trim() || undefined,
      unit: (formData.get("unit") as string)?.trim() || undefined,
      unitPrice,
    });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke oprette katalogvare" };
  }
  revalidatePath("/materialer");
  notifyChange();
  return {};
}

export async function deleteCatalogItemAction(id: number): Promise<MaterialerActionResult> {
  const session = await requireOwnerSession();
  try {
    await deleteCatalogItem(session, id);
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke slette katalogvare" };
  }
  revalidatePath("/materialer");
  notifyChange();
  return {};
}

export type SearchCatalogBestPriceResult = {
  matches?: Awaited<ReturnType<typeof findBestPriceAcrossSuppliers>>;
  error?: string;
};

export async function searchCatalogBestPriceAction(query: string): Promise<SearchCatalogBestPriceResult> {
  const session = await requireOwnerSession();
  try {
    const matches = await findBestPriceAcrossSuppliers(session, query);
    return { matches };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke søge i kataloget" };
  }
}

export type ListCatalogItemsResult = { items?: Awaited<ReturnType<typeof listCatalogItemsForSupplier>>; error?: string };

export async function listCatalogItemsForSupplierAction(supplierId: number): Promise<ListCatalogItemsResult> {
  const session = await requireOwnerSession();
  try {
    const items = await listCatalogItemsForSupplier(session, supplierId);
    return { items };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke hente katalogvarer" };
  }
}

export type ImportCatalogResult = {
  created?: number;
  failures?: { row: number; reason: string }[];
  error?: string;
};

export async function importCatalogAction(supplierId: number, formData: FormData): Promise<ImportCatalogResult> {
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return { error: "Vælg en CSV-fil" };
  }

  const session = await requireOwnerSession();
  try {
    const csvText = await file.text();
    const rows = parseCatalogCsv(csvText);
    const { created, failures } = await bulkImportCatalogItems(session, supplierId, rows);
    revalidatePath("/materialer");
    notifyChange();
    return { created, failures };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke læse CSV-filen" };
  }
}

export type AutoDraftPurchaseOrdersResult = {
  ordersCreated?: Awaited<ReturnType<typeof autoDraftPurchaseOrders>>["ordersCreated"];
  unmatched?: { requestId: number; item: string }[];
  error?: string;
};

export async function autoDraftPurchaseOrdersAction(projectId: number): Promise<AutoDraftPurchaseOrdersResult> {
  const session = await requireOwnerSession();
  try {
    const result = await autoDraftPurchaseOrders(session, projectId);
    revalidatePath("/materialer");
    revalidatePath(`/projekter/${projectId}/materialer`);
    notifyChange();
    return result;
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke oprette indkøbsordrer" };
  }
}

export type GetPurchaseOrderResult = { purchaseOrder?: Awaited<ReturnType<typeof getPurchaseOrder>>; error?: string };

export async function getPurchaseOrderAction(id: number): Promise<GetPurchaseOrderResult> {
  const session = await requireOwnerSession();
  try {
    const purchaseOrder = await getPurchaseOrder(session, id);
    return { purchaseOrder };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke hente indkøbsordre" };
  }
}

export type AdvancePurchaseOrderStatusResult = { error?: string };

export async function advancePurchaseOrderStatusAction(
  id: number,
  toStatus: "sent" | "confirmed" | "received"
): Promise<AdvancePurchaseOrderStatusResult> {
  const session = await requireOwnerSession();
  try {
    await advancePurchaseOrderStatus(session, id, toStatus);
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke opdatere status" };
  }
  revalidatePath("/materialer");
  notifyChange();
  return {};
}

export async function decideMaterialRequestAction(requestId: number, decision: "approved" | "rejected") {
  const session = await requireOwnerSession();
  const request = await decideMaterialRequest(session, requestId, decision);
  revalidatePath("/materialer");
  revalidatePath(`/projekter/${request.projectId}/materialer`);
  notifyChange();
}

export async function markFulfilledAction(requestId: number) {
  const session = await requireOwnerSession();
  const request = await markMaterialRequestFulfilled(session, requestId);
  revalidatePath("/materialer");
  revalidatePath(`/projekter/${request.projectId}/materialer`);
  notifyChange();
}

export async function createMaterialRequestAction(
  projectId: number,
  data: { item: string; quantity: string; urgency?: "normal" | "urgent"; note?: string }
) {
  const session = await requireOwnerSession();
  await requestMaterial(session, projectId, data);
  revalidatePath("/materialer");
  revalidatePath(`/projekter/${projectId}/materialer`);
  notifyChange();
}

export async function updateMaterialRequestAction(
  requestId: number,
  data: { item: string; quantity: string; urgency?: "normal" | "urgent"; note?: string }
) {
  const session = await requireOwnerSession();
  const request = await updateMaterialRequest(session, requestId, { ...data, note: data.note ?? null });
  revalidatePath("/materialer");
  revalidatePath(`/projekter/${request.projectId}/materialer`);
  notifyChange();
}

export async function deleteMaterialRequestAction(requestId: number) {
  const session = await requireOwnerSession();
  const request = await deleteMaterialRequest(session, requestId);
  revalidatePath("/materialer");
  revalidatePath(`/projekter/${request.projectId}/materialer`);
  notifyChange();
}
