"use server";

import { requireOwnerSession } from "@/lib/data/session";
import { findBestPriceAcrossSuppliers } from "@/lib/data/catalog";

export type SearchCatalogResult = {
  matches?: Awaited<ReturnType<typeof findBestPriceAcrossSuppliers>>;
  error?: string;
};

export async function searchCatalogAction(query: string): Promise<SearchCatalogResult> {
  const session = await requireOwnerSession();
  try {
    const matches = await findBestPriceAcrossSuppliers(session, query);
    return { matches };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke søge i kataloget" };
  }
}
