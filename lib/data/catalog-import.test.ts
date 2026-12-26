import { describe, it, expect, afterEach } from "vitest";
import { createTestUser, deleteTestUser } from "@/db/test-helpers";
import { createSupplier, deleteSupplier } from "./suppliers";
import { listCatalogItemsForSupplier } from "./catalog";
import { parseCatalogCsv, bulkImportCatalogItems } from "./catalog-import";
import type { AppSession } from "./session";

const cleanupUsers: number[] = [];

afterEach(async () => {
  for (const id of cleanupUsers.splice(0)) await deleteTestUser(id);
});

function ownerSession(user: { id: number; organizationId: number }): AppSession {
  return { user: { id: user.id, role: "owner", organizationId: user.organizationId } };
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
});
