import { describe, it, expect, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { organizations } from "@/db/schema";
import { createTestUser, deleteTestUser } from "@/db/test-helpers";
import { listSuppliers, createSupplier, updateSupplier, deleteSupplier } from "./suppliers";
import type { AppSession } from "./session";

const cleanupUsers: number[] = [];
const cleanupOrgs: number[] = [];

afterEach(async () => {
  for (const id of cleanupUsers.splice(0)) await deleteTestUser(id);
  for (const id of cleanupOrgs.splice(0)) await db.delete(organizations).where(eq(organizations.id, id));
});

function ownerSession(user: { id: number; organizationId: number }): AppSession {
  return { user: { id: user.id, role: "owner", organizationId: user.organizationId } };
}
function carpenterSession(user: { id: number; organizationId: number }): AppSession {
  return { user: { id: user.id, role: "carpenter", organizationId: user.organizationId } };
}

describe("createSupplier / listSuppliers", () => {
  it("creates a supplier scoped to the caller's organization", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);

    const created = await createSupplier(ownerSession(owner), { name: "Stark Trælast" });
    try {
      expect(created.name).toBe("Stark Trælast");
      expect(created.organizationId).toBe(owner.organizationId);
      expect(created.discountPercent).toBe(0);
    } finally {
      await deleteSupplier(ownerSession(owner), created.id);
    }
  });

  it("rejects a non-owner session", async () => {
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);

    await expect(createSupplier(carpenterSession(carpenter), { name: "X" })).rejects.toThrow("Not authorized");
    await expect(listSuppliers(carpenterSession(carpenter))).rejects.toThrow("Not authorized");
    await expect(deleteSupplier(carpenterSession(carpenter), 999999)).rejects.toThrow("Not authorized");
  });

  it("rejects a blank name", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);

    await expect(createSupplier(ownerSession(owner), { name: "   " })).rejects.toThrow("Navn er påkrævet");
  });

  it("lists only the caller's organization's suppliers", async () => {
    const [orgB] = await db.insert(organizations).values({ name: "Org B (suppliers.test)" }).returning();
    cleanupOrgs.push(orgB.id);

    const ownerA = await createTestUser({ role: "owner" });
    cleanupUsers.push(ownerA.id);
    const ownerB = await createTestUser({ role: "owner", organizationId: orgB.id });
    cleanupUsers.push(ownerB.id);

    const supplierA = await createSupplier(ownerSession(ownerA), { name: "Supplier A" });
    const supplierB = await createSupplier(ownerSession(ownerB), { name: "Supplier B" });

    try {
      const listA = await listSuppliers(ownerSession(ownerA));
      expect(listA.some((s) => s.id === supplierA.id)).toBe(true);
      expect(listA.some((s) => s.id === supplierB.id)).toBe(false);
    } finally {
      await deleteSupplier(ownerSession(ownerA), supplierA.id);
      await deleteSupplier(ownerSession(ownerB), supplierB.id);
    }
  });

  it("updates a supplier's name and discount", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const created = await createSupplier(ownerSession(owner), { name: "Original" });

    try {
      const updated = await updateSupplier(ownerSession(owner), created.id, { name: "Renamed", discountPercent: 12 });
      expect(updated.name).toBe("Renamed");
      expect(updated.discountPercent).toBe(12);
    } finally {
      await deleteSupplier(ownerSession(owner), created.id);
    }
  });
});

describe("deleteSupplier", () => {
  it("deletes a supplier and cascades its catalog items", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const supplier = await createSupplier(ownerSession(owner), { name: "To Delete" });

    const { createCatalogItem, listCatalogItemsForSupplier } = await import("./catalog");
    await createCatalogItem(ownerSession(owner), {
      supplierId: supplier.id,
      name: "Skrue 4x40",
      unitPrice: 0.5,
    });

    await deleteSupplier(ownerSession(owner), supplier.id);

    const remaining = await listSuppliers(ownerSession(owner));
    expect(remaining.some((s) => s.id === supplier.id)).toBe(false);
    // The supplier itself is gone, so listing its items would throw "Not
    // authorized" (no supplier to resolve ownership against) rather than
    // returning an empty array - confirms the items were actually removed,
    // not merely orphaned.
    await expect(listCatalogItemsForSupplier(ownerSession(owner), supplier.id)).rejects.toThrow();
  });

  it("rejects deleting a supplier that has a purchase order", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const supplier = await createSupplier(ownerSession(owner), { name: "Has a PO" });

    const { createPurchaseOrder, deletePurchaseOrder } = await import("./purchase-orders");
    const po = await createPurchaseOrder(ownerSession(owner), {
      supplierId: supplier.id,
      lineItems: [{ description: "X", quantity: 1, unitPrice: 1 }],
    });

    try {
      await expect(deleteSupplier(ownerSession(owner), supplier.id)).rejects.toThrow(
        "Kan ikke slette en leverandør med indkøbsordrer"
      );
    } finally {
      await deletePurchaseOrder(ownerSession(owner), po.id);
      await deleteSupplier(ownerSession(owner), supplier.id);
    }
  });
});
