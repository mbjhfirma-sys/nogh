import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/realtime", () => ({ notifyChange: vi.fn() }));
vi.mock("@/lib/data/session", () => ({
  requireOwnerSession: vi.fn().mockResolvedValue({ user: { id: 1, role: "owner" } }),
}));
vi.mock("@/lib/data/quotes", () => ({
  createQuote: vi.fn(),
  updateQuoteDraft: vi.fn(),
  createNewVersion: vi.fn(),
  duplicateQuote: vi.fn(),
  sendQuote: vi.fn(),
  sendQuoteFollowUp: vi.fn(),
  listQuoteVersions: vi.fn(),
}));

import {
  createQuote,
  updateQuoteDraft,
  createNewVersion,
  duplicateQuote,
  sendQuote,
  sendQuoteFollowUp,
  listQuoteVersions,
} from "@/lib/data/quotes";
import { notifyChange } from "@/lib/realtime";
import {
  createQuoteAction,
  updateQuoteDraftAction,
  createNewVersionAction,
  duplicateQuoteAction,
  sendQuoteAction,
  sendQuoteFollowUpAction,
  listQuoteVersionsAction,
} from "./actions";

const validLineItem = {
  description: "Materialer",
  quantity: 10,
  costPricePerUnit: 100,
  sellPricePerUnit: 150,
};

describe("createQuoteAction", () => {
  beforeEach(() => {
    vi.mocked(createQuote).mockReset();
    vi.mocked(notifyChange).mockClear();
  });

  it("returns an error without calling createQuote when validation fails", async () => {
    const result = await createQuoteAction({ customerId: 1, title: "", lineItems: [] });
    expect(result.error).toBeTruthy();
    expect(createQuote).not.toHaveBeenCalled();
    expect(notifyChange).not.toHaveBeenCalled();
  });

  it("calls createQuote with the validated data and returns it as data", async () => {
    const quote = { id: 1, title: "Nyt tag" } as never;
    vi.mocked(createQuote).mockResolvedValueOnce(quote);
    const result = await createQuoteAction({ customerId: 1, title: "Nyt tag", lineItems: [validLineItem] });
    expect(createQuote).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ customerId: 1, title: "Nyt tag" })
    );
    expect(result.data).toEqual(quote);
    expect(notifyChange).toHaveBeenCalledTimes(1);
  });

  it("returns the thrown message as an error instead of throwing, without notifying", async () => {
    vi.mocked(createQuote).mockRejectedValueOnce(new Error("Adressen tilhører ikke den valgte kunde"));
    const result = await createQuoteAction({ customerId: 1, title: "Nyt tag", lineItems: [] });
    expect(result.error).toBe("Adressen tilhører ikke den valgte kunde");
    expect(notifyChange).not.toHaveBeenCalled();
  });
});

describe("updateQuoteDraftAction", () => {
  beforeEach(() => {
    vi.mocked(updateQuoteDraft).mockReset();
    vi.mocked(notifyChange).mockClear();
  });

  it("returns an error without calling updateQuoteDraft when validation fails", async () => {
    const result = await updateQuoteDraftAction(1, { title: "", lineItems: [] });
    expect(result.error).toBeTruthy();
    expect(updateQuoteDraft).not.toHaveBeenCalled();
    expect(notifyChange).not.toHaveBeenCalled();
  });

  it("calls updateQuoteDraft with the quote id and validated data", async () => {
    const quote = { id: 1, title: "Nyt tag" } as never;
    vi.mocked(updateQuoteDraft).mockResolvedValueOnce(quote);
    const result = await updateQuoteDraftAction(1, { title: "Nyt tag", lineItems: [validLineItem] });
    expect(updateQuoteDraft).toHaveBeenCalledWith(
      expect.anything(),
      1,
      expect.objectContaining({ title: "Nyt tag" })
    );
    expect(result.data).toEqual(quote);
    expect(notifyChange).toHaveBeenCalledTimes(1);
  });

  it("returns the thrown message as an error instead of throwing, without notifying", async () => {
    vi.mocked(updateQuoteDraft).mockRejectedValueOnce(new Error("Kun kladder kan redigeres"));
    const result = await updateQuoteDraftAction(1, { title: "Nyt tag", lineItems: [] });
    expect(result.error).toBe("Kun kladder kan redigeres");
    expect(notifyChange).not.toHaveBeenCalled();
  });
});

describe("createNewVersionAction", () => {
  beforeEach(() => {
    vi.mocked(createNewVersion).mockReset();
    vi.mocked(notifyChange).mockClear();
  });

  it("calls createNewVersion with the quote id", async () => {
    const quote = { id: 2, quoteNumber: "2026-0001", version: 2 } as never;
    vi.mocked(createNewVersion).mockResolvedValueOnce(quote);
    const result = await createNewVersionAction(1);
    expect(createNewVersion).toHaveBeenCalledWith(expect.anything(), 1);
    expect(result.data).toEqual(quote);
    expect(notifyChange).toHaveBeenCalledTimes(1);
  });

  it("returns the thrown message as an error instead of throwing, without notifying", async () => {
    vi.mocked(createNewVersion).mockRejectedValueOnce(
      new Error("Et udkast redigeres direkte - det kan ikke få en ny version")
    );
    const result = await createNewVersionAction(1);
    expect(result.error).toBe("Et udkast redigeres direkte - det kan ikke få en ny version");
    expect(notifyChange).not.toHaveBeenCalled();
  });
});

describe("duplicateQuoteAction", () => {
  beforeEach(() => {
    vi.mocked(duplicateQuote).mockReset();
    vi.mocked(notifyChange).mockClear();
  });

  it("calls duplicateQuote with the quote id, target customer and address", async () => {
    const quote = { id: 3 } as never;
    vi.mocked(duplicateQuote).mockResolvedValueOnce(quote);
    const result = await duplicateQuoteAction(1, 5, 9);
    expect(duplicateQuote).toHaveBeenCalledWith(expect.anything(), 1, 5, 9);
    expect(result.data).toEqual(quote);
    expect(notifyChange).toHaveBeenCalledTimes(1);
  });

  it("returns the thrown message as an error instead of throwing, without notifying", async () => {
    vi.mocked(duplicateQuote).mockRejectedValueOnce(new Error("Quote not found"));
    const result = await duplicateQuoteAction(1, 5);
    expect(result.error).toBe("Quote not found");
    expect(notifyChange).not.toHaveBeenCalled();
  });
});

describe("sendQuoteAction", () => {
  beforeEach(() => {
    vi.mocked(sendQuote).mockReset();
    vi.mocked(notifyChange).mockClear();
  });

  it("calls sendQuote with the quote id", async () => {
    const quote = { id: 1, status: "sent" } as never;
    vi.mocked(sendQuote).mockResolvedValueOnce(quote);
    const result = await sendQuoteAction(1);
    expect(sendQuote).toHaveBeenCalledWith(expect.anything(), 1);
    expect(result.data).toEqual(quote);
    expect(notifyChange).toHaveBeenCalledTimes(1);
  });

  it("returns the thrown message as an error instead of throwing, without notifying", async () => {
    vi.mocked(sendQuote).mockRejectedValueOnce(new Error("Kunden har ingen e-mailadresse"));
    const result = await sendQuoteAction(1);
    expect(result.error).toBe("Kunden har ingen e-mailadresse");
    expect(notifyChange).not.toHaveBeenCalled();
  });

  it("passes a given template through to sendQuote", async () => {
    const quote = { id: 1, status: "sent", template: "minimal" } as never;
    vi.mocked(sendQuote).mockResolvedValueOnce(quote);
    const result = await sendQuoteAction(1, "minimal");
    expect(sendQuote).toHaveBeenCalledWith(expect.anything(), 1, "minimal");
    expect(result.data).toEqual(quote);
  });
});

describe("sendQuoteFollowUpAction", () => {
  beforeEach(() => {
    vi.mocked(sendQuoteFollowUp).mockReset();
    vi.mocked(notifyChange).mockClear();
  });

  it("calls sendQuoteFollowUp with the quote id", async () => {
    const quote = { id: 1, status: "sent" } as never;
    vi.mocked(sendQuoteFollowUp).mockResolvedValueOnce(quote);
    const result = await sendQuoteFollowUpAction(1);
    expect(sendQuoteFollowUp).toHaveBeenCalledWith(expect.anything(), 1);
    expect(result.data).toEqual(quote);
    expect(notifyChange).toHaveBeenCalledTimes(1);
  });

  it("returns the thrown message as an error instead of throwing, without notifying", async () => {
    vi.mocked(sendQuoteFollowUp).mockRejectedValueOnce(new Error("Kun afsendte tilbud kan få en påmindelse"));
    const result = await sendQuoteFollowUpAction(1);
    expect(result.error).toBe("Kun afsendte tilbud kan få en påmindelse");
    expect(notifyChange).not.toHaveBeenCalled();
  });
});

describe("listQuoteVersionsAction", () => {
  beforeEach(() => {
    vi.mocked(listQuoteVersions).mockReset();
  });

  it("calls listQuoteVersions with the quote number and returns the versions as data", async () => {
    const versions = [
      { id: 1, quoteNumber: "2026-0001", version: 1 },
      { id: 2, quoteNumber: "2026-0001", version: 2 },
    ] as never;
    vi.mocked(listQuoteVersions).mockResolvedValueOnce(versions);
    const result = await listQuoteVersionsAction("2026-0001");
    expect(listQuoteVersions).toHaveBeenCalledWith(expect.anything(), "2026-0001");
    expect(result.data).toEqual(versions);
  });

  it("returns the thrown message as an error instead of throwing", async () => {
    vi.mocked(listQuoteVersions).mockRejectedValueOnce(new Error("Not authorized"));
    const result = await listQuoteVersionsAction("2026-0001");
    expect(result.error).toBe("Not authorized");
  });
});
