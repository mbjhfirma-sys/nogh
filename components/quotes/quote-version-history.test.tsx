import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QuoteVersionHistory } from "./quote-version-history";
import { listQuoteVersionsAction, createNewVersionAction } from "@/app/(owner)/tilbud/actions";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock("@/app/(owner)/tilbud/actions", () => ({
  listQuoteVersionsAction: vi.fn(),
  createNewVersionAction: vi.fn(),
}));

beforeEach(() => {
  push.mockReset();
  vi.mocked(listQuoteVersionsAction).mockReset();
  vi.mocked(createNewVersionAction).mockReset();
});

describe("QuoteVersionHistory", () => {
  it("renders every version with its status and a link to its own quote detail page", async () => {
    vi.mocked(listQuoteVersionsAction).mockResolvedValue({
      data: [
        { id: 10, quoteNumber: "2026-0001", version: 1, status: "rejected" },
        { id: 11, quoteNumber: "2026-0001", version: 2, status: "sent" },
      ] as never,
    });

    render(<QuoteVersionHistory quoteNumber="2026-0001" currentQuoteId={11} />);

    await waitFor(() => expect(screen.getByText("Version 1").closest("a")).toHaveAttribute("href", "/tilbud/10"));
    expect(screen.getByText("Version 2").closest("a")).toHaveAttribute("href", "/tilbud/11");
    expect(screen.getByText("Afvist")).toBeInTheDocument();
    expect(screen.getByText("Sendt")).toBeInTheDocument();
  });

  it("shows an 'Opret ny version' button when the current version isn't a draft, and navigates to the new version on success", async () => {
    vi.mocked(listQuoteVersionsAction).mockResolvedValue({
      data: [{ id: 11, quoteNumber: "2026-0001", version: 2, status: "sent" }] as never,
    });
    vi.mocked(createNewVersionAction).mockResolvedValue({ data: { id: 12 } as never });

    render(<QuoteVersionHistory quoteNumber="2026-0001" currentQuoteId={11} />);

    await waitFor(() => expect(screen.getByText("Opret ny version")).toBeInTheDocument());
    fireEvent.click(screen.getByText("Opret ny version"));

    await waitFor(() => expect(createNewVersionAction).toHaveBeenCalledWith(11));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/tilbud/12"));
  });

  it("hides the 'Opret ny version' button while the current version is a draft", async () => {
    vi.mocked(listQuoteVersionsAction).mockResolvedValue({
      data: [{ id: 11, quoteNumber: "2026-0001", version: 1, status: "draft" }] as never,
    });

    render(<QuoteVersionHistory quoteNumber="2026-0001" currentQuoteId={11} />);

    await waitFor(() => expect(screen.getByText("Version 1")).toBeInTheDocument());
    expect(screen.queryByText("Opret ny version")).not.toBeInTheDocument();
  });
});
