import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { ComposeMessageDialog } from "./compose-message-dialog";
import { CommunicationLog } from "./communication-log";

const { showToast } = vi.hoisted(() => ({ showToast: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ showToast }) }));

beforeEach(() => showToast.mockReset());

describe("failed customer communications", () => {
  it("shows a failed send as an error toast and keeps the dialog open", async () => {
    const onClose = vi.fn();
    const { container } = render(
      <ComposeMessageDialog
        mode="sms"
        customerId={1}
        defaultTo="12345678"
        onSend={vi.fn().mockResolvedValue({ error: "Fejl" })}
        onClose={onClose}
        onSent={vi.fn()}
      />
    );
    fireEvent.change(container.querySelector("textarea")!, { target: { value: "Hej" } });
    fireEvent.click(screen.getByText("Send"));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Fejl", "error"));
    expect(onClose).not.toHaveBeenCalled();
  });

  it("shows a failed manual log as an error toast", async () => {
    render(
      <CommunicationLog
        customerId={1}
        initialCommunications={[]}
        customerEmail={null}
        customerPhone={null}
        onLogManual={vi.fn().mockResolvedValue({ error: "Fejl" })}
        onSendEmail={vi.fn()}
        onSendSms={vi.fn()}
      />
    );
    fireEvent.change(screen.getByPlaceholderText("Log en besked..."), { target: { value: "Ringede" } });
    fireEvent.click(screen.getByText("Log besked"));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Fejl", "error"));
  });
});
