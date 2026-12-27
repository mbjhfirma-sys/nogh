import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@/lib/data/invoices", () => ({ getInvoiceByToken: vi.fn(), recordInvoiceView: vi.fn() }));
vi.mock("next/navigation", () => ({ notFound: vi.fn(() => { throw new Error("notFound() called"); }) }));

import { getInvoiceByToken, recordInvoiceView } from "@/lib/data/invoices";
import { generateMetadata, default as PublicInvoicePage } from "./page";

const props = (token: string) => ({ params: Promise.resolve({ token }) });

function baseInvoice(
  overrides: Partial<{
    status: "draft" | "sent" | "paid" | "overdue" | "void";
    lineItems: { id: number; description: string; quantity: number; costPricePerUnit?: number; sellPricePerUnit: number }[];
  }> = {}
) {
  return {
    id: 1,
    organizationName: "Hansens Snedkeri",
    customerName: "Jens Jensen",
    invoiceNumber: "F-2026-0001",
    status: overrides.status ?? "sent",
    issuedAt: "2026-12-01",
    dueAt: "2026-12-15",
    lineItems: overrides.lineItems ?? [{ id: 1, description: "Træ", quantity: 2, sellPricePerUnit: 150 }],
  } as never;
}

describe("public invoice page metadata", () => {
  beforeEach(() => {
    vi.mocked(getInvoiceByToken).mockReset();
  });

  it("is titled with the organization the invoice is from", async () => {
    vi.mocked(getInvoiceByToken).mockResolvedValue(baseInvoice());

    const metadata = await generateMetadata(props("tok"));

    expect(metadata.title).toBe("Faktura fra Hansens Snedkeri");
    expect(metadata.description).toBe("Faktura F-2026-0001");
  });

  it("falls back to a generic title for an unknown token, and when the lookup fails", async () => {
    vi.mocked(getInvoiceByToken).mockResolvedValueOnce(null);
    expect((await generateMetadata(props("unknown"))).title).toBe("Faktura");

    vi.mocked(getInvoiceByToken).mockRejectedValueOnce(new Error("db down"));
    expect((await generateMetadata(props("broken"))).title).toBe("Faktura");
  });
});

describe("public invoice page view tracking and rendering", () => {
  beforeEach(() => {
    vi.mocked(getInvoiceByToken).mockReset();
    vi.mocked(recordInvoiceView).mockReset();
  });

  it("records a view once an invoice is resolved, and renders its total read-only", async () => {
    vi.mocked(getInvoiceByToken).mockResolvedValue(baseInvoice());

    render(await PublicInvoicePage(props("tok-view")));

    expect(recordInvoiceView).toHaveBeenCalledWith("tok-view");
    expect(recordInvoiceView).toHaveBeenCalledTimes(1);
    // 2 x 150 kr = 300 kr subtotal, 25% moms = 75 kr, total 375 kr.
    expect(screen.getByText("375,00 kr.")).toBeInTheDocument();
    expect(screen.getByText("Faktura F-2026-0001")).toBeInTheDocument();
    expect(screen.getByText("Jens Jensen")).toBeInTheDocument();
  });

  it("never records a view for an unknown token (notFound branch)", async () => {
    vi.mocked(getInvoiceByToken).mockResolvedValue(null);

    await expect(PublicInvoicePage(props("unknown"))).rejects.toThrow("notFound() called");

    expect(recordInvoiceView).not.toHaveBeenCalled();
  });

  it.each([
    ["sent", "Sendt"],
    ["overdue", "Forfalden"],
    ["paid", "Betalt"],
  ] as const)("shows a Danish status badge for %s", async (status, label) => {
    vi.mocked(getInvoiceByToken).mockResolvedValue(baseInvoice({ status }));

    render(await PublicInvoicePage(props("tok-status")));

    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it("never renders the cost price - only the sell-side total reaches the customer", async () => {
    vi.mocked(getInvoiceByToken).mockResolvedValue(
      baseInvoice({
        lineItems: [{ id: 1, description: "Terrassebrædder", quantity: 1, costPricePerUnit: 876, sellPricePerUnit: 543 }],
      })
    );

    const { container } = render(await PublicInvoicePage(props("tok-cost")));

    expect(container.textContent).toContain("543");
    expect(container.textContent).not.toContain("876");
  });
});
