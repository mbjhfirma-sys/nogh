import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@/lib/data/quotes", () => ({ getQuoteByToken: vi.fn(), recordQuoteView: vi.fn() }));
vi.mock("@/components/quotes/accept-reject-form", () => ({ AcceptRejectForm: () => null }));
vi.mock("@/components/quotes/public-quote-view", () => ({ PublicQuoteView: () => null }));
vi.mock("next/navigation", () => ({ notFound: vi.fn(() => { throw new Error("notFound() called"); }) }));

import { getQuoteByToken, recordQuoteView } from "@/lib/data/quotes";
import { generateMetadata, default as PublicQuotePage } from "./page";
import QuoteNotFound, { metadata as notFoundMetadata } from "../not-found";

const props = (token: string) => ({ params: Promise.resolve({ token }) });

describe("public quote page metadata", () => {
  beforeEach(() => {
    vi.mocked(getQuoteByToken).mockReset();
  });

  it("is titled with the organization the quote is from", async () => {
    vi.mocked(getQuoteByToken).mockResolvedValue({
      organizationName: "Hansens Snedkeri",
      quoteNumber: "2026-0001",
      title: "Terrasse",
    } as never);

    const metadata = await generateMetadata(props("tok"));

    expect(metadata.title).toBe("Tilbud fra Hansens Snedkeri");
    // The root layout's description names one specific tenant too.
    expect(metadata.description).toBe("Tilbud 2026-0001: Terrasse");
  });

  it("falls back to a generic title for an unknown token, and when the lookup fails", async () => {
    vi.mocked(getQuoteByToken).mockResolvedValueOnce(null);
    expect((await generateMetadata(props("unknown"))).title).toBe("Tilbud");

    vi.mocked(getQuoteByToken).mockRejectedValueOnce(new Error("db down"));
    expect((await generateMetadata(props("broken"))).title).toBe("Tilbud");
  });
});

describe("public quote page view tracking", () => {
  beforeEach(() => {
    vi.mocked(getQuoteByToken).mockReset();
    vi.mocked(recordQuoteView).mockReset();
  });

  it("records a view once a quote is resolved", async () => {
    vi.mocked(getQuoteByToken).mockResolvedValue({
      id: 1,
      status: "sent",
      organizationName: "Hansens Snedkeri",
      quoteNumber: "2026-0001",
      title: "Terrasse",
    } as never);

    await PublicQuotePage(props("tok-view"));

    expect(recordQuoteView).toHaveBeenCalledWith("tok-view");
    expect(recordQuoteView).toHaveBeenCalledTimes(1);
  });

  it("never records a view for an unknown token (notFound branch)", async () => {
    vi.mocked(getQuoteByToken).mockResolvedValue(null);

    await expect(PublicQuotePage(props("unknown"))).rejects.toThrow("notFound() called");

    expect(recordQuoteView).not.toHaveBeenCalled();
  });
});

describe("public quote not-found page", () => {
  it("explains a dead link in Danish", () => {
    render(<QuoteNotFound />);
    expect(screen.getByRole("heading", { name: "Tilbuddet findes ikke" })).toBeInTheDocument();
    expect(screen.getByText(/nyere version/)).toBeInTheDocument();
    expect(notFoundMetadata.title).toBe("Tilbud");
  });
});
