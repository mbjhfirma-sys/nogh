import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/data/session", () => ({
  requireOwnerSession: vi.fn().mockResolvedValue({ user: { id: 1, role: "owner", organizationId: 1 } }),
}));
vi.mock("@/lib/data/catalog", () => ({
  findBestPriceAcrossSuppliers: vi.fn(),
}));

import { searchCatalogAction } from "./catalog-search-actions";
import { findBestPriceAcrossSuppliers } from "@/lib/data/catalog";

describe("searchCatalogAction", () => {
  it("returns matches from findBestPriceAcrossSuppliers", async () => {
    vi.mocked(findBestPriceAcrossSuppliers).mockResolvedValue([
      { supplierId: 1, supplierName: "Stark Trælast", catalogItemId: 5, itemName: "Skrue 4x40", rawPrice: 1, effectivePrice: 1 },
    ]);
    const result = await searchCatalogAction("Skrue 4x40");
    expect(result.matches).toHaveLength(1);
    expect(result.error).toBeUndefined();
  });

  it("returns an error when the data layer rejects", async () => {
    vi.mocked(findBestPriceAcrossSuppliers).mockRejectedValue(new Error("Not authorized"));
    const result = await searchCatalogAction("X");
    expect(result.error).toBe("Not authorized");
  });
});
