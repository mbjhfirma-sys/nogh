import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { EmbedFormPanel } from "./embed-form-panel";
import { regeneratePublicFormKeyAction } from "@/app/(owner)/indstillinger/actions";

const { showToast } = vi.hoisted(() => ({ showToast: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ showToast }) }));
vi.mock("@/app/(owner)/indstillinger/actions", () => ({
  regeneratePublicFormKeyAction: vi.fn(),
}));

beforeEach(() => {
  showToast.mockReset();
  vi.mocked(regeneratePublicFormKeyAction).mockReset();
});

describe("EmbedFormPanel", () => {
  it("shows a generate button when there is no key yet", () => {
    render(<EmbedFormPanel initialKey={null} appUrl="https://app.example.dk" />);
    expect(screen.getByText("Generér indlejringskode")).toBeInTheDocument();
    expect(screen.queryByText("Generér ny nøgle")).not.toBeInTheDocument();
  });

  it("generating shows the embed snippet containing the key, and a regenerate button", async () => {
    vi.mocked(regeneratePublicFormKeyAction).mockResolvedValue({ key: "abc123" });
    render(<EmbedFormPanel initialKey={null} appUrl="https://app.example.dk" />);

    fireEvent.click(screen.getByText("Generér indlejringskode"));
    await waitFor(() => expect(screen.getByText("Generér ny nøgle")).toBeInTheDocument());
    expect(screen.getByText(/data-key="abc123"/)).toBeInTheDocument();
    expect(screen.getByText(/https:\/\/app\.example\.dk\/inquiry-widget\.js/)).toBeInTheDocument();
  });

  it("already having a key shows the snippet immediately, and regenerating replaces it", async () => {
    vi.mocked(regeneratePublicFormKeyAction).mockResolvedValue({ key: "new-key-456" });
    render(<EmbedFormPanel initialKey="old-key-123" appUrl="https://app.example.dk" />);

    expect(screen.getByText(/data-key="old-key-123"/)).toBeInTheDocument();
    fireEvent.click(screen.getByText("Generér ny nøgle"));
    await waitFor(() => expect(screen.getByText(/data-key="new-key-456"/)).toBeInTheDocument());
    expect(screen.queryByText(/data-key="old-key-123"/)).not.toBeInTheDocument();
  });
});
