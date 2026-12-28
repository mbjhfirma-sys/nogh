import { describe, it, expect, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { organizations, quoteLineItems, quotes } from "@/db/schema";
import { createTestUser, deleteTestUser, createTestCustomer, deleteTestCustomer } from "@/db/test-helpers";
import { createSupplier, deleteSupplier } from "./suppliers";
import {
  createCatalogItem,
  listCatalogItemsForSupplier,
  deleteCatalogItem,
  effectivePrice,
  findBestPriceAcrossSuppliers,
  findBestPricesAcrossSuppliers,
} from "./catalog";
import { createQuote } from "./quotes";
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

describe("deleteCatalogItem (link integrity)", () => {
  it("sets a quote line item's catalogItemId to null, without touching the rest of the line, when the catalog item is deleted", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const supplier = await createSupplier(ownerSession(owner), { name: "Supplier" });
    const item = await createCatalogItem(ownerSession(owner), { supplierId: supplier.id, name: "Skrue 4x40", unitPrice: 1 });
    const customer = await createTestCustomer({ organizationId: owner.organizationId });

    const quote = await createQuote(ownerSession(owner), {
      customerId: customer.id,
      title: "Test",
      lineItems: [
        {
          description: "Skrue 4x40",
          quantity: 10,
          costPricePerUnit: 0.9,
          sellPricePerUnit: 1.5,
          catalogItemId: item.id,
        },
      ],
    });

    try {
      await deleteCatalogItem(ownerSession(owner), item.id);

      const [lineItem] = await db.select().from(quoteLineItems).where(eq(quoteLineItems.quoteId, quote.id));
      expect(lineItem.catalogItemId).toBeNull();
      expect(lineItem.description).toBe("Skrue 4x40");
      expect(lineItem.costPricePerUnit).toBe(0.9);
    } finally {
      await db.delete(quoteLineItems).where(eq(quoteLineItems.quoteId, quote.id));
      await db.delete(quotes).where(eq(quotes.id, quote.id));
      await deleteTestCustomer(customer.id);
      await deleteSupplier(ownerSession(owner), supplier.id);
    }
  });
});

describe("findBestPriceAcrossSuppliers", () => {
  it("surfaces the lowest effective price across suppliers for a matching name, normalized by whitespace/case", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const supplierA = await createSupplier(ownerSession(owner), { name: "Supplier A" });
    const supplierB = await createSupplier(ownerSession(owner), { name: "Supplier B", discountPercent: 20 });
    // A name unique to this test run (not the literal "Spunset 95mm" other
    // test files' fixtures also use in this same default org) - a shared
    // literal name collided across concurrently-running test files under
    // full-suite load, since this exact-length assertion is sensitive to
    // any extra matching row from another file.
    const itemName = `Spunset 95mm (${Math.random().toString(36).slice(2, 10)})`;

    try {
      await createCatalogItem(ownerSession(owner), { supplierId: supplierA.id, name: itemName, unitPrice: 100 });
      await createCatalogItem(ownerSession(owner), { supplierId: supplierB.id, name: ` ${itemName.toLowerCase()} `, unitPrice: 120 });

      const results = await findBestPriceAcrossSuppliers(ownerSession(owner), itemName);
      expect(results).toHaveLength(2);
      expect(results[0].supplierName).toBe("Supplier B");
      expect(results[0].effectivePrice).toBe(96);
      expect(results[1].supplierName).toBe("Supplier A");
      expect(results[1].effectivePrice).toBe(100);
    } finally {
      await deleteSupplier(ownerSession(owner), supplierA.id);
      await deleteSupplier(ownerSession(owner), supplierB.id);
    }
  });

  it("does not match items with a different name", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const supplier = await createSupplier(ownerSession(owner), { name: "Supplier" });

    try {
      await createCatalogItem(ownerSession(owner), { supplierId: supplier.id, name: "Spunset 95mm", unitPrice: 100 });
      const results = await findBestPriceAcrossSuppliers(ownerSession(owner), `Query that matches nothing (${Math.random()})`);
      expect(results).toHaveLength(0);
    } finally {
      await deleteSupplier(ownerSession(owner), supplier.id);
    }
  });

  it("only matches within the caller's own organization", async () => {
    const [orgB] = await db.insert(organizations).values({ name: "Org B (catalog.test best-price)" }).returning();
    cleanupOrgs.push(orgB.id);

    const ownerA = await createTestUser({ role: "owner" });
    cleanupUsers.push(ownerA.id);
    const ownerB = await createTestUser({ role: "owner", organizationId: orgB.id });
    cleanupUsers.push(ownerB.id);
    const supplierB = await createSupplier(ownerSession(ownerB), { name: "Supplier B" });

    // A name unique to this test (not "Spunset 95mm", which other test files
    // in the default org also use) - a shared literal name briefly collided
    // across concurrently-running test files under full-suite load, since
    // ownerA here sits in the same default org those other fixtures use.
    const uniqueName = `Org-boundary-test-item-${Math.random().toString(36).slice(2, 10)}`;

    try {
      await createCatalogItem(ownerSession(ownerB), { supplierId: supplierB.id, name: uniqueName, unitPrice: 50 });
      const results = await findBestPriceAcrossSuppliers(ownerSession(ownerA), uniqueName);
      expect(results).toHaveLength(0);
    } finally {
      await deleteSupplier(ownerSession(ownerB), supplierB.id);
    }
  });

  it("rejects a non-owner session", async () => {
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);

    await expect(findBestPriceAcrossSuppliers(carpenterSession(carpenter), "X")).rejects.toThrow("Not authorized");
  });
});

describe("findBestPricesAcrossSuppliers", () => {
  it("resolves each name independently in one batched call, and only within the caller's own organization", async () => {
    const [orgB] = await db.insert(organizations).values({ name: "Org B (catalog.test batched best-price)" }).returning();
    cleanupOrgs.push(orgB.id);

    const ownerA = await createTestUser({ role: "owner" });
    cleanupUsers.push(ownerA.id);
    const ownerB = await createTestUser({ role: "owner", organizationId: orgB.id });
    cleanupUsers.push(ownerB.id);
    const supplierA = await createSupplier(ownerSession(ownerA), { name: "Supplier A" });
    const supplierB = await createSupplier(ownerSession(ownerB), { name: "Supplier B" });

    const suffix = Math.random().toString(36).slice(2, 10);
    const nameOwnedByA = `Batched-best-price-A-${suffix}`;
    const nameOwnedByB = `Batched-best-price-B-${suffix}`;

    try {
      await createCatalogItem(ownerSession(ownerA), { supplierId: supplierA.id, name: nameOwnedByA, unitPrice: 100 });
      await createCatalogItem(ownerSession(ownerB), { supplierId: supplierB.id, name: nameOwnedByB, unitPrice: 50 });

      const results = await findBestPricesAcrossSuppliers(ownerSession(ownerA), [nameOwnedByA, nameOwnedByB]);

      const matchesForA = results.get(nameOwnedByA)!;
      expect(matchesForA).toHaveLength(1);
      expect(matchesForA[0].supplierName).toBe("Supplier A");

      // Org B's own matching item must not leak into org A's batched lookup,
      // even though both names were searched in the same call.
      expect(results.get(nameOwnedByB)).toEqual([]);
    } finally {
      await deleteSupplier(ownerSession(ownerA), supplierA.id);
      await deleteSupplier(ownerSession(ownerB), supplierB.id);
    }
  });

  it("normalizes by whitespace/case, and resolves two different original search strings that share a normalized key to the same matches", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const supplier = await createSupplier(ownerSession(owner), { name: "Supplier" });
    const itemName = `Batched-best-price-case-${Math.random().toString(36).slice(2, 10)}`;
    const differentlyCasedQuery = ` ${itemName.toUpperCase()} `;

    try {
      await createCatalogItem(ownerSession(owner), { supplierId: supplier.id, name: itemName, unitPrice: 100 });

      const results = await findBestPricesAcrossSuppliers(ownerSession(owner), [itemName, differentlyCasedQuery]);

      expect(results.get(itemName)).toHaveLength(1);
      expect(results.get(differentlyCasedQuery)).toHaveLength(1);
      expect(results.get(itemName)![0].catalogItemId).toBe(results.get(differentlyCasedQuery)![0].catalogItemId);
    } finally {
      await deleteSupplier(ownerSession(owner), supplier.id);
    }
  });

  it("rejects a non-owner session", async () => {
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);

    await expect(findBestPricesAcrossSuppliers(carpenterSession(carpenter), ["X"])).rejects.toThrow("Not authorized");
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
