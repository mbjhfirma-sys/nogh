import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { GenerateInvoiceDialog } from "./generate-invoice-dialog";
import { generateInvoiceFromQuoteAction, generateInvoiceFromProjectAction } from "@/app/(owner)/fakturaer/actions";

const pushMock = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: pushMock, refresh: vi.fn() }) }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock("@/app/(owner)/fakturaer/actions", () => ({
  generateInvoiceFromQuoteAction: vi.fn(),
  generateInvoiceFromProjectAction: vi.fn(),
}));

const quotes = [{ id: 1, quoteNumber: "2026-0001", title: "Nyt køkken", customerName: "Hansen Tømrer ApS" }];
const projects = [{ id: 7, name: "Hansen-huset", address: "Vej 1", customerName: "Hansen Tømrer ApS" }];

beforeEach(() => {
  vi.mocked(generateInvoiceFromQuoteAction).mockReset();
  vi.mocked(generateInvoiceFromProjectAction).mockReset();
  pushMock.mockReset();
});

describe("GenerateInvoiceDialog", () => {
  it("generates from a selected quote and navigates to the created invoice", async () => {
    vi.mocked(generateInvoiceFromQuoteAction).mockResolvedValue({ data: { id: 42 } as never });

    const { container } = render(<GenerateInvoiceDialog availableQuotes={quotes} availableProjects={projects} />);
    fireEvent.click(screen.getByText("Opret faktura"));
    const quoteSelect = container.querySelector<HTMLSelectElement>('select[name="quoteId"]')!;
    fireEvent.change(quoteSelect, { target: { value: "1" } });
    fireEvent.click(screen.getByText("Generér faktura"));

    await waitFor(() => expect(generateInvoiceFromQuoteAction).toHaveBeenCalledWith(1));
    expect(generateInvoiceFromProjectAction).not.toHaveBeenCalled();
    await waitFor(() => expect(pushMock).toHaveBeenCalledWith("/fakturaer/42"));
  });

  it("switches to the project picker, generates and navigates straight through when nothing was skipped", async () => {
    vi.mocked(generateInvoiceFromProjectAction).mockResolvedValue({
      data: { invoice: { id: 43 }, skippedMaterials: [] } as never,
    });

    const { container } = render(<GenerateInvoiceDialog availableQuotes={quotes} availableProjects={projects} />);
    fireEvent.click(screen.getByText("Opret faktura"));
    fireEvent.click(screen.getByLabelText("Fra projekt"));
    const projectSelect = container.querySelector<HTMLSelectElement>('select[name="projectId"]')!;
    fireEvent.change(projectSelect, { target: { value: "7" } });
    fireEvent.click(screen.getByText("Generér faktura"));

    await waitFor(() => expect(generateInvoiceFromProjectAction).toHaveBeenCalledWith(7));
    await waitFor(() => expect(pushMock).toHaveBeenCalledWith("/fakturaer/43"));
  });

  it("shows the skippedMaterials note instead of navigating immediately, when materials were skipped", async () => {
    vi.mocked(generateInvoiceFromProjectAction).mockResolvedValue({
      data: { invoice: { id: 44 }, skippedMaterials: ["Skruer", "Maling"] } as never,
    });

    const { container } = render(<GenerateInvoiceDialog availableQuotes={quotes} availableProjects={projects} />);
    fireEvent.click(screen.getByText("Opret faktura"));
    fireEvent.click(screen.getByLabelText("Fra projekt"));
    const projectSelect = container.querySelector<HTMLSelectElement>('select[name="projectId"]')!;
    fireEvent.change(projectSelect, { target: { value: "7" } });
    fireEvent.click(screen.getByText("Generér faktura"));

    await waitFor(() => expect(screen.getByText("Skruer")).toBeInTheDocument());
    expect(screen.getByText("Maling")).toBeInTheDocument();
    expect(pushMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText("Gå til faktura"));
    expect(pushMock).toHaveBeenCalledWith("/fakturaer/44");
  });

  it("shows a validation error and does not call either action when nothing is selected", async () => {
    render(<GenerateInvoiceDialog availableQuotes={quotes} availableProjects={projects} />);
    fireEvent.click(screen.getByText("Opret faktura"));
    fireEvent.click(screen.getByText("Generér faktura"));

    expect(screen.getByText("Vælg venligst en kilde til fakturaen")).toBeInTheDocument();
    expect(generateInvoiceFromQuoteAction).not.toHaveBeenCalled();
    expect(generateInvoiceFromProjectAction).not.toHaveBeenCalled();
  });

  it("surfaces a thrown error from the server action instead of navigating", async () => {
    vi.mocked(generateInvoiceFromQuoteAction).mockResolvedValue({
      error: "Kan kun oprette faktura fra et accepteret tilbud",
    });

    const { container } = render(<GenerateInvoiceDialog availableQuotes={quotes} availableProjects={projects} />);
    fireEvent.click(screen.getByText("Opret faktura"));
    const quoteSelect = container.querySelector<HTMLSelectElement>('select[name="quoteId"]')!;
    fireEvent.change(quoteSelect, { target: { value: "1" } });
    fireEvent.click(screen.getByText("Generér faktura"));

    await waitFor(() => expect(screen.getByText("Kan kun oprette faktura fra et accepteret tilbud")).toBeInTheDocument());
    expect(pushMock).not.toHaveBeenCalled();
  });

  it("disables the generate button when the selected source has no eligible options", () => {
    render(<GenerateInvoiceDialog availableQuotes={[]} availableProjects={[]} />);
    fireEvent.click(screen.getByText("Opret faktura"));
    expect(screen.getByText("Ingen accepterede tilbud uden faktura.")).toBeInTheDocument();
    expect(screen.getByText("Generér faktura").closest("button")).toBeDisabled();
  });
});
