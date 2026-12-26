import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@/lib/data/quotes", () => ({ getQuoteByToken: vi.fn() }));
vi.mock("@/components/quotes/accept-reject-form", () => ({ AcceptRejectForm: () => null }));

import { getQuoteByToken } from "@/lib/data/quotes";
import { generateMetadata } from "./page";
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

describe("public quote not-found page", () => {
  it("explains a dead link in Danish", () => {
    render(<QuoteNotFound />);
    expect(screen.getByRole("heading", { name: "Tilbuddet findes ikke" })).toBeInTheDocument();
    expect(screen.getByText(/nyere version/)).toBeInTheDocument();
    expect(notFoundMetadata.title).toBe("Tilbud");
  });
});
