import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { SendQuoteDialog } from "./send-quote-dialog";
import { sendQuoteAction, sendQuoteFollowUpAction } from "@/app/(owner)/tilbud/actions";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock("@/app/(owner)/tilbud/actions", () => ({
  sendQuoteAction: vi.fn(),
  sendQuoteFollowUpAction: vi.fn(),
}));

beforeEach(() => {
  vi.mocked(sendQuoteAction).mockReset();
  vi.mocked(sendQuoteFollowUpAction).mockReset();
});

describe("SendQuoteDialog", () => {
  it("opens the dialog, shows a preview, and calls sendQuoteAction on confirm for a draft quote", async () => {
    vi.mocked(sendQuoteAction).mockResolvedValue({ data: { id: 1, status: "sent" } as never });

    render(
      <SendQuoteDialog
        quoteId={1}
        status="draft"
        template="standard"
        customerName="Mette Nielsen"
        customerEmail="mette@example.com"
        lineItemCount={3}
        totalInclVat={12500}
      />
    );

    fireEvent.click(screen.getByText("Send tilbud"));
    expect(screen.getByText("Mette Nielsen")).toBeInTheDocument();
    expect(screen.getByText("mette@example.com")).toBeInTheDocument();
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(screen.getByText("12.500 kr.")).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("button", { name: "Send tilbud" })[1]);

    await waitFor(() => expect(sendQuoteAction).toHaveBeenCalledWith(1, "standard"));
    expect(sendQuoteFollowUpAction).not.toHaveBeenCalled();
  });

  it("lets the owner pick a visual template before sending a draft, and passes the selection to sendQuoteAction", async () => {
    vi.mocked(sendQuoteAction).mockResolvedValue({ data: { id: 1, status: "sent" } as never });

    render(
      <SendQuoteDialog
        quoteId={1}
        status="draft"
        template="standard"
        customerName="Mette Nielsen"
        customerEmail="mette@example.com"
        lineItemCount={3}
        totalInclVat={12500}
      />
    );

    fireEvent.click(screen.getByText("Send tilbud"));
    fireEvent.click(screen.getByLabelText("Minimal"));
    fireEvent.click(screen.getAllByRole("button", { name: "Send tilbud" })[1]);

    await waitFor(() => expect(sendQuoteAction).toHaveBeenCalledWith(1, "minimal"));
  });

  it("calls sendQuoteFollowUpAction instead, for a quote already sent", async () => {
    vi.mocked(sendQuoteFollowUpAction).mockResolvedValue({ data: { id: 1, status: "sent" } as never });

    render(
      <SendQuoteDialog
        quoteId={1}
        status="sent"
        template="standard"
        customerName="Mette Nielsen"
        customerEmail="mette@example.com"
        lineItemCount={3}
        totalInclVat={12500}
      />
    );

    fireEvent.click(screen.getByText("Send påmindelse"));
    fireEvent.click(screen.getAllByRole("button", { name: "Send påmindelse" })[1]);

    await waitFor(() => expect(sendQuoteFollowUpAction).toHaveBeenCalledWith(1));
    expect(sendQuoteAction).not.toHaveBeenCalled();
  });

  it("warns but does not disable sending when the customer has no direct e-mail - the server's own check (primary-contact fallback included) is the real gate", async () => {
    vi.mocked(sendQuoteAction).mockResolvedValue({ data: { id: 1, status: "sent" } as never });

    render(
      <SendQuoteDialog
        quoteId={1}
        status="draft"
        template="standard"
        customerName="Mette Nielsen"
        customerEmail={null}
        lineItemCount={3}
        totalInclVat={12500}
      />
    );

    fireEvent.click(screen.getByText("Send tilbud"));
    expect(screen.getByText(/ingen e-mailadresse registreret direkte/i)).toBeInTheDocument();
    const confirmButton = screen.getAllByRole("button", { name: "Send tilbud" })[1];
    expect(confirmButton).not.toBeDisabled();

    fireEvent.click(confirmButton);
    await waitFor(() => expect(sendQuoteAction).toHaveBeenCalledWith(1, "standard"));
  });

  it("surfaces the server's own 'no e-mail' error via toast when the server-side check rejects the send", async () => {
    vi.mocked(sendQuoteAction).mockResolvedValue({ error: "Kunden har ingen e-mailadresse" });

    render(
      <SendQuoteDialog
        quoteId={1}
        status="draft"
        template="standard"
        customerName="Mette Nielsen"
        customerEmail={null}
        lineItemCount={3}
        totalInclVat={12500}
      />
    );

    fireEvent.click(screen.getByText("Send tilbud"));
    fireEvent.click(screen.getAllByRole("button", { name: "Send tilbud" })[1]);

    await waitFor(() => expect(screen.getByText("Kunden har ingen e-mailadresse")).toBeInTheDocument());
  });

  it("renders nothing for an already-responded quote (accepted/rejected)", () => {
    const { container, rerender } = render(
      <SendQuoteDialog
        quoteId={1}
        status="accepted"
        template="standard"
        customerName="Mette Nielsen"
        customerEmail="mette@example.com"
        lineItemCount={3}
        totalInclVat={12500}
      />
    );
    expect(container).toBeEmptyDOMElement();

    rerender(
      <SendQuoteDialog
        quoteId={1}
        status="rejected"
        template="standard"
        customerName="Mette Nielsen"
        customerEmail="mette@example.com"
        lineItemCount={3}
        totalInclVat={12500}
      />
    );
    expect(container).toBeEmptyDOMElement();
  });
});
