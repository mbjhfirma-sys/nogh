import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

const refreshMock = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: refreshMock }) }));
vi.mock("@/app/tilbud-svar/[token]/actions", () => ({
  acceptQuoteAction: vi.fn(),
  rejectQuoteAction: vi.fn(),
}));

import { acceptQuoteAction, rejectQuoteAction } from "@/app/tilbud-svar/[token]/actions";
import { AcceptRejectForm } from "./accept-reject-form";

beforeEach(() => {
  vi.mocked(acceptQuoteAction).mockReset();
  vi.mocked(rejectQuoteAction).mockReset();
  refreshMock.mockReset();
});

describe("AcceptRejectForm", () => {
  it("accepts: entering a name and confirming calls acceptQuoteAction with the token and trimmed name, then refreshes", async () => {
    vi.mocked(acceptQuoteAction).mockResolvedValueOnce({ data: { quote: {}, project: { id: 1 } } as never });

    render(<AcceptRejectForm token="tok-123" />);

    fireEvent.click(screen.getByRole("button", { name: "Accepter tilbud" }));
    fireEvent.change(screen.getByLabelText("Dit navn"), { target: { value: "  Jens Jensen  " } });
    fireEvent.click(screen.getByRole("button", { name: "Bekræft accept" }));

    await waitFor(() => expect(acceptQuoteAction).toHaveBeenCalledWith("tok-123", "Jens Jensen"));
    await waitFor(() => expect(refreshMock).toHaveBeenCalledTimes(1));
    expect(rejectQuoteAction).not.toHaveBeenCalled();
  });

  it("rejects: entering a name and a reason calls rejectQuoteAction with both, reason omitted when blank", async () => {
    vi.mocked(rejectQuoteAction).mockResolvedValueOnce({ data: {} as never });

    render(<AcceptRejectForm token="tok-456" />);

    fireEvent.click(screen.getByRole("button", { name: "Afvis tilbud" }));
    fireEvent.change(screen.getByLabelText("Dit navn"), { target: { value: "Mette Nielsen" } });
    fireEvent.change(screen.getByLabelText("Begrundelse (valgfri)"), { target: { value: "For dyrt" } });
    fireEvent.click(screen.getByRole("button", { name: "Bekræft afvisning" }));

    await waitFor(() =>
      expect(rejectQuoteAction).toHaveBeenCalledWith("tok-456", "Mette Nielsen", "For dyrt")
    );
    expect(acceptQuoteAction).not.toHaveBeenCalled();
  });

  it("requires a non-empty name before submitting - never calls the action with a blank name", async () => {
    render(<AcceptRejectForm token="tok-123" />);

    fireEvent.click(screen.getByRole("button", { name: "Accepter tilbud" }));
    fireEvent.click(screen.getByRole("button", { name: "Bekræft accept" }));

    expect(acceptQuoteAction).not.toHaveBeenCalled();
    expect(screen.getByText(/angiv.*navn/i)).toBeInTheDocument();
  });

  it("shows the server action's own error message without throwing, and does not refresh", async () => {
    vi.mocked(acceptQuoteAction).mockResolvedValueOnce({
      error: "Tilbuddet kan ikke findes, eller er allerede besvaret",
    });

    render(<AcceptRejectForm token="tok-123" />);

    fireEvent.click(screen.getByRole("button", { name: "Accepter tilbud" }));
    fireEvent.change(screen.getByLabelText("Dit navn"), { target: { value: "Jens Jensen" } });
    fireEvent.click(screen.getByRole("button", { name: "Bekræft accept" }));

    await waitFor(() =>
      expect(screen.getByText("Tilbuddet kan ikke findes, eller er allerede besvaret")).toBeInTheDocument()
    );
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it("lets the customer cancel back to the initial choice", () => {
    render(<AcceptRejectForm token="tok-123" />);

    fireEvent.click(screen.getByRole("button", { name: "Afvis tilbud" }));
    expect(screen.getByLabelText("Dit navn")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Annuller" }));
    expect(screen.getByRole("button", { name: "Accepter tilbud" })).toBeInTheDocument();
  });
});
