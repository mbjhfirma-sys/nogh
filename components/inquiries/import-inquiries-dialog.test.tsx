import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { ImportInquiriesDialog } from "./import-inquiries-dialog";
import { importInquiriesAction } from "@/app/(owner)/henvendelser/actions";

const { showToast } = vi.hoisted(() => ({ showToast: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ showToast }) }));
vi.mock("@/app/(owner)/henvendelser/actions", () => ({
  importInquiriesAction: vi.fn(),
}));

function uploadFile() {
  const input = document.querySelector("input[type=file]") as HTMLInputElement;
  const file = new File(["subject\nNyt tag"], "henvendelser.csv", { type: "text/csv" });
  fireEvent.change(input, { target: { files: [file] } });
}

beforeEach(() => {
  showToast.mockReset();
  vi.mocked(importInquiriesAction).mockReset();
});

describe("ImportInquiriesDialog", () => {
  it("uploads a file and shows a '2 oprettet, 1 fejlede' style summary", async () => {
    vi.mocked(importInquiriesAction).mockResolvedValue({
      created: 2,
      failures: [{ row: 2, reason: "Emne er påkrævet" }],
    });
    render(<ImportInquiriesDialog />);
    uploadFile();

    await waitFor(() => expect(showToast).toHaveBeenCalledWith("2 oprettet, 1 fejlede", "error"));
    expect(screen.getByText(/Række 2: Emne er påkrævet/)).toBeInTheDocument();
  });

  it("shows a success toast and no failure list when every row is created", async () => {
    vi.mocked(importInquiriesAction).mockResolvedValue({ created: 2, failures: [] });
    render(<ImportInquiriesDialog />);
    uploadFile();

    await waitFor(() => expect(showToast).toHaveBeenCalledWith("2 oprettet, 0 fejlede", "success"));
    expect(screen.queryByText(/kunne ikke importeres/)).not.toBeInTheDocument();
  });

  it("shows an error toast when the action itself fails", async () => {
    vi.mocked(importInquiriesAction).mockResolvedValue({ error: "Vælg en CSV-fil" });
    render(<ImportInquiriesDialog />);
    uploadFile();

    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Vælg en CSV-fil", "error"));
  });
});
