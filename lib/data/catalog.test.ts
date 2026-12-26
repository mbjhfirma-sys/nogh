import { describe, it, expect, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { organizations } from "@/db/schema";
import { createTestUser, deleteTestUser } from "@/db/test-helpers";
import { createSupplier, deleteSupplier } from "./suppliers";
import { createCatalogItem, listCatalogItemsForSupplier, deleteCatalogItem, effectivePrice } from "./catalog";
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

describe("createCatalogItem / listCatalogItemsForSupplier", () => {
  it("creates a catalog item under a supplier owned by the caller's organization", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const supplier = await createSupplier(ownerSession(owner), { name: "Stark Trælast" });

    try {
      const item = await createCatalogItem(ownerSession(owner), {
        supplierId: supplier.id,
        name: "Skrue 4x40",
        sku: "SK440",
        unit: "stk",
        unitPrice: 0.5,
      });
      expect(item.name).toBe("Skrue 4x40");
      expect(item.organizationId).toBe(owner.organizationId);

      const items = await listCatalogItemsForSupplier(ownerSession(owner), supplier.id);
      expect(items.some((i) => i.id === item.id)).toBe(true);
    } finally {
      await deleteSupplier(ownerSession(owner), supplier.id);
    }
  });

  it("rejects creating a catalog item under another organization's supplier", async () => {
    const [orgB] = await db.insert(organizations).values({ name: "Org B (catalog.test)" }).returning();
    cleanupOrgs.push(orgB.id);

    const ownerA = await createTestUser({ role: "owner" });
    cleanupUsers.push(ownerA.id);
    const ownerB = await createTestUser({ role: "owner", organizationId: orgB.id });
    cleanupUsers.push(ownerB.id);
    const supplierB = await createSupplier(ownerSession(ownerB), { name: "Supplier B" });

    try {
      await expect(
        createCatalogItem(ownerSession(ownerA), { supplierId: supplierB.id, name: "X", unitPrice: 1 })
      ).rejects.toThrow("Not authorized");
      await expect(listCatalogItemsForSupplier(ownerSession(ownerA), supplierB.id)).rejects.toThrow("Not authorized");
    } finally {
      await deleteSupplier(ownerSession(ownerB), supplierB.id);
    }
  });

  it("rejects a non-owner session", async () => {
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);

    await expect(
      createCatalogItem(carpenterSession(carpenter), { supplierId: 1, name: "X", unitPrice: 1 })
    ).rejects.toThrow("Not authorized");
  });

  it("deletes a catalog item", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const supplier = await createSupplier(ownerSession(owner), { name: "Supplier" });
    const item = await createCatalogItem(ownerSession(owner), { supplierId: supplier.id, name: "X", unitPrice: 1 });

    try {
      await deleteCatalogItem(ownerSession(owner), item.id);
      const items = await listCatalogItemsForSupplier(ownerSession(owner), supplier.id);
      expect(items.some((i) => i.id === item.id)).toBe(false);
    } finally {
      await deleteSupplier(ownerSession(owner), supplier.id);
    }
  });
});

describe("effectivePrice", () => {
  it("returns the raw price when discountPercent is 0", () => {
    expect(effectivePrice(100, 0)).toBe(100);
  });

  it("applies the discount", () => {
    expect(effectivePrice(100, 10)).toBe(90);
  });
});
