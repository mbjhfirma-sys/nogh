import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QuoteEditor } from "./quote-editor";
import { SendQuoteDialog } from "./send-quote-dialog";
import { QuoteUnsavedChangesProvider } from "./quote-unsaved-changes";
import { sendQuoteAction, updateQuoteDraftAction } from "@/app/(owner)/tilbud/actions";
import type { Customer } from "@/lib/data/customers";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock("@/app/(owner)/projekter/actions", () => ({
  listCustomerAddressesAction: vi.fn().mockResolvedValue({ data: [] }),
}));
vi.mock("@/app/(owner)/tilbud/actions", () => ({
  createQuoteAction: vi.fn(),
  updateQuoteDraftAction: vi.fn(),
  sendQuoteAction: vi.fn(),
  sendQuoteFollowUpAction: vi.fn(),
}));

const quote = {
  id: 7,
  customerId: 1,
  customerAddressId: null,
  title: "Terrasse",
  discountPercent: null,
  status: "draft",
  lineItems: [
    { id: 1, description: "Træ", category: null, quantity: 1, unit: null, costPricePerUnit: 100, sellPricePerUnit: 150 },
  ],
} as never;

// Same arrangement as app/(owner)/tilbud/[id]/page.tsx: siblings under one provider.
function renderDetail() {
  render(
    <QuoteUnsavedChangesProvider>
      <SendQuoteDialog
        quoteId={7}
        status="draft"
        template="standard"
        customerName="Kunde A"
        customerEmail="a@example.com"
        lineItemCount={1}
        totalInclVat={187.5}
      />
      <QuoteEditor customers={[{ id: 1, name: "Kunde A" } as Customer]} quote={quote} />
    </QuoteUnsavedChangesProvider>
  );
}

const sendButton = () => screen.getAllByRole("button", { name: "Send tilbud" })[0];
const price = () => screen.getByLabelText("Salgspris pr. enhed");
const unsavedMessage = () => screen.queryByText(/gem dine ændringer/i);

beforeEach(() => {
  vi.mocked(sendQuoteAction).mockReset().mockResolvedValue({ data: { id: 7 } as never });
  vi.mocked(updateQuoteDraftAction).mockReset();
});

describe("sending a quote with unsaved edits", () => {
  it("allows sending an untouched quote", async () => {
    renderDetail();
    expect(sendButton()).toBeEnabled();
    expect(unsavedMessage()).not.toBeInTheDocument();
  });

  it("blocks sending while there are unsaved edits, and allows it again once they are saved", async () => {
    vi.mocked(updateQuoteDraftAction).mockResolvedValue({ data: { id: 7 } as never });
    renderDetail();

    fireEvent.change(price(), { target: { value: "200" } });
    expect(sendButton()).toBeDisabled();
    expect(unsavedMessage()).toBeInTheDocument();
    fireEvent.click(sendButton());
    expect(screen.getAllByRole("button", { name: "Send tilbud" })).toHaveLength(1);

    fireEvent.click(screen.getByText("Gem"));
    await waitFor(() => expect(sendButton()).toBeEnabled());
    expect(unsavedMessage()).not.toBeInTheDocument();

    fireEvent.click(sendButton());
    fireEvent.click(screen.getAllByRole("button", { name: "Send tilbud" })[1]);
    await waitFor(() => expect(sendQuoteAction).toHaveBeenCalledWith(7, "standard"));
  });

  it("stays blocked when saving fails", async () => {
    vi.mocked(updateQuoteDraftAction).mockResolvedValue({ error: "Beskrivelse er påkrævet" });
    renderDetail();

    fireEvent.change(price(), { target: { value: "200" } });
    fireEvent.click(screen.getByText("Gem"));

    await waitFor(() => expect(screen.getByText("Beskrivelse er påkrævet")).toBeInTheDocument());
    expect(sendButton()).toBeDisabled();
  });

  it("unblocks when an edit is typed back to its saved value", () => {
    renderDetail();
    fireEvent.change(price(), { target: { value: "200" } });
    expect(sendButton()).toBeDisabled();
    fireEvent.change(price(), { target: { value: "150" } });
    expect(sendButton()).toBeEnabled();
  });
});
