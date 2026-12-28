import { describe, it, expect, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { organizations } from "@/db/schema";
import { createTestUser, deleteTestUser } from "@/db/test-helpers";
import { createSupplier, deleteSupplier } from "./suppliers";
import { listCatalogItemsForSupplier } from "./catalog";
import { parseCatalogCsv, bulkImportCatalogItems } from "./catalog-import";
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

describe("parseCatalogCsv", () => {
  it("parses a CSV with name, sku, unit, and unitPrice columns", () => {
    const csv = "name,sku,unit,unitPrice\nSkrue 4x40,SK440,stk,0.5\n";
    const rows = parseCatalogCsv(csv);
    expect(rows).toEqual([{ name: "Skrue 4x40", sku: "SK440", unit: "stk", unitPrice: 0.5 }]);
  });

  it("returns null unitPrice for a blank or non-numeric cell", () => {
    const csv = "name,sku,unit,unitPrice\nSøm 3x80,SM380,stk,\nTom,,,abc\n";
    const rows = parseCatalogCsv(csv);
    expect(rows[0].unitPrice).toBeNull();
    expect(rows[1].unitPrice).toBeNull();
  });
});

describe("bulkImportCatalogItems", () => {
  it("imports valid rows and reports failures for invalid ones without aborting", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const supplier = await createSupplier(ownerSession(owner), { name: "Stark Trælast" });

    try {
      const rows = [
        { name: "Skrue 4x40", sku: "SK440", unit: "stk", unitPrice: 0.5 },
        { name: "", sku: "", unit: "", unitPrice: null },
        { name: "Søm 3x80", sku: "SM380", unit: "stk", unitPrice: null },
      ];
      const result = await bulkImportCatalogItems(ownerSession(owner), supplier.id, rows);
      expect(result.created).toBe(1);
      expect(result.failures).toEqual([
        { row: 2, reason: "Navn er påkrævet" },
        { row: 3, reason: "Pris er påkrævet og skal være et tal" },
      ]);

      const items = await listCatalogItemsForSupplier(ownerSession(owner), supplier.id);
      expect(items).toHaveLength(1);
      expect(items[0].name).toBe("Skrue 4x40");
    } finally {
      await deleteSupplier(ownerSession(owner), supplier.id);
    }
  });

  it("rejects a non-owner session and creates no rows", async () => {
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);

    await expect(
      bulkImportCatalogItems(carpenterSession(carpenter), 1, [{ name: "X", unitPrice: 1 }])
    ).rejects.toThrow("Not authorized");
  });

  it("rejects importing into another organization's supplier and creates no rows", async () => {
    const [orgB] = await db.insert(organizations).values({ name: "Org B (catalog-import.test)" }).returning();
    cleanupOrgs.push(orgB.id);
    const ownerA = await createTestUser({ role: "owner" });
    cleanupUsers.push(ownerA.id);
    const ownerB = await createTestUser({ role: "owner", organizationId: orgB.id });
    cleanupUsers.push(ownerB.id);
    const supplierB = await createSupplier(ownerSession(ownerB), { name: "Supplier B" });

    try {
      await expect(
        bulkImportCatalogItems(ownerSession(ownerA), supplierB.id, [{ name: "X", unitPrice: 1 }])
      ).rejects.toThrow("Not authorized");

      const items = await listCatalogItemsForSupplier(ownerSession(ownerB), supplierB.id);
      expect(items).toHaveLength(0);
    } finally {
      await deleteSupplier(ownerSession(ownerB), supplierB.id);
    }
  });

  it("imports more rows than fit in a single INSERT's bound-parameter limit, chunking the insert", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const supplier = await createSupplier(ownerSession(owner), { name: "Stark Trælast (bulk)" });

    // One unchunked multi-row INSERT for this row shape (6 bound params per
    // row: organizationId, supplierId, name, sku, unit, unitPrice) hits
    // Postgres's 65,535-bound-parameter-per-statement limit at 10,923 rows -
    // this count is deliberately one row past that line.
    const ROW_COUNT = 10923;
    const rows = Array.from({ length: ROW_COUNT }, (_, i) => ({ name: `Bulk item ${i}`, unitPrice: 1 }));

    try {
      const result = await bulkImportCatalogItems(ownerSession(owner), supplier.id, rows);
      expect(result.created).toBe(ROW_COUNT);
      expect(result.failures).toEqual([]);
    } finally {
      await deleteSupplier(ownerSession(owner), supplier.id);
    }
  }, 60000);
});
