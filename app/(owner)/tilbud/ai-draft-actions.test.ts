import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/data/session", () => ({
  requireOwnerSession: vi.fn().mockResolvedValue({ user: { id: 1, role: "owner", organizationId: 7 } }),
}));
vi.mock("@/lib/ai/quote-draft", () => ({
  draftQuoteLineItems: vi.fn(),
  QuoteDraftError: class QuoteDraftError extends Error {},
}));

import { draftQuoteLineItems, QuoteDraftError } from "@/lib/ai/quote-draft";
import { draftQuoteLineItemsAction } from "./ai-draft-actions";

const draftedLineItem = {
  description: "Gulvbrædder, eg",
  category: null,
  quantity: 10,
  unit: "m2",
  costPricePerUnit: 100,
  sellPricePerUnit: 150,
  sectionName: null,
  needsPricing: false,
};

beforeEach(() => {
  vi.mocked(draftQuoteLineItems).mockReset();
});

describe("draftQuoteLineItemsAction", () => {
  it("returns ok:false with a Danish message when AI drafting is unconfigured", async () => {
    vi.mocked(draftQuoteLineItems).mockRejectedValue(new QuoteDraftError("AI-udkast er ikke konfigureret endnu"));

    const result = await draftQuoteLineItemsAction("Nyt badeværelse");

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/ikke konfigureret|kunne ikke/i);
  });

  it("returns ok:true with the drafted line items on success", async () => {
    vi.mocked(draftQuoteLineItems).mockResolvedValue([draftedLineItem]);

    const result = await draftQuoteLineItemsAction("Nyt badeværelse");

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.lineItems).toEqual([draftedLineItem]);
    expect(draftQuoteLineItems).toHaveBeenCalledWith(7, "Nyt badeværelse");
  });

  it("surfaces a generic Danish error for an unexpected (non-QuoteDraftError) failure, without leaking internals", async () => {
    vi.mocked(draftQuoteLineItems).mockRejectedValue(new Error("connection reset by peer"));

    const result = await draftQuoteLineItemsAction("Nyt badeværelse");

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).not.toContain("connection reset");
      expect(result.error).toMatch(/kunne ikke/i);
    }
  });
});
