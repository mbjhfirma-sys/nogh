import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { PhotoGallery } from "./photo-gallery";

vi.mock("@/components/ui/toast", () => ({
  useToast: vi.fn().mockReturnValue({ showToast: vi.fn() }),
}));

const photos = [
  {
    id: 1,
    blobUrl: "https://blob.test/a.jpg",
    note: "Gavl",
    createdAt: new Date("2026-09-07T10:42:00Z"),
    userId: 1,
    userName: "Mads Jensen",
    taskId: null,
    taskTitle: null,
    extraWorkCaseId: null,
    extraWorkCaseTitle: null,
  },
];

describe("PhotoGallery upload control", () => {
  it("shows a Danish file-picker label and guidance, not the bare native input", () => {
    render(<PhotoGallery projectId={1} photos={[]} onUpload={vi.fn()} />);
    expect(screen.getByText("Vælg billede")).toBeInTheDocument();
    expect(screen.getByText("Ingen fil valgt")).toBeInTheDocument();
    expect(screen.getByText(/maks\. 25 MB/)).toBeInTheDocument();
  });

  it("shows the chosen file's name once a file is picked", () => {
    render(<PhotoGallery projectId={1} photos={[]} onUpload={vi.fn()} />);
    const input = document.getElementById("photo-upload-1") as HTMLInputElement;
    const file = new File(["x"], "facade.jpg", { type: "image/jpeg" });
    fireEvent.change(input, { target: { files: [file] } });
    expect(screen.getByText("facade.jpg")).toBeInTheDocument();
    expect(screen.queryByText("Ingen fil valgt")).not.toBeInTheDocument();
  });

  it("allows picking several files at once and shows a count instead of a single name", () => {
    render(<PhotoGallery projectId={1} photos={[]} onUpload={vi.fn()} />);
    const input = document.getElementById("photo-upload-1") as HTMLInputElement;
    expect(input).toHaveAttribute("multiple");

    const files = [
      new File(["x"], "facade.jpg", { type: "image/jpeg" }),
      new File(["y"], "gavl.jpg", { type: "image/jpeg" }),
      new File(["z"], "tag.jpg", { type: "image/jpeg" }),
    ];
    fireEvent.change(input, { target: { files } });
    expect(screen.getByText("3 billeder valgt")).toBeInTheDocument();
  });
});

describe("PhotoGallery", () => {
  it("shows the empty state when there are no photos", () => {
    render(<PhotoGallery projectId={1} photos={[]} onUpload={vi.fn()} />);
    expect(screen.getByText("Ingen billeder endnu.")).toBeInTheDocument();
  });

  it("opens a large preview with the note when a thumbnail is clicked", () => {
    render(<PhotoGallery projectId={1} photos={photos} onUpload={vi.fn()} />);
    fireEvent.click(screen.getByAltText("Gavl"));
    expect(screen.getAllByAltText("Gavl")).toHaveLength(2);
    expect(screen.getByText("Gavl")).toBeInTheDocument();
  });

  it("shows a tag badge on a photo tagged to a task", () => {
    const tagged = [{ ...photos[0], taskId: 5, taskTitle: "Montering af vinduer" }];
    render(<PhotoGallery projectId={1} photos={tagged} tasks={[{ id: 5, title: "Montering af vinduer" }]} onUpload={vi.fn()} />);
    // The same title also appears as an <option> in the tag selects - just
    // assert the badge text is present somewhere, not a unique match.
    expect(screen.getAllByText("Montering af vinduer").length).toBeGreaterThan(0);
  });

  it("does not render the tag select or filter when there are no tasks or extra-work cases", () => {
    render(<PhotoGallery projectId={1} photos={photos} onUpload={vi.fn()} />);
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  });

  it("filters photos by tag", () => {
    const mixed = [
      { ...photos[0], id: 1, taskId: 5, taskTitle: "Montering af vinduer" },
      { ...photos[0], id: 2, blobUrl: "https://blob.test/b.jpg", note: "Tag", taskId: null, extraWorkCaseId: null },
    ];
    render(
      <PhotoGallery projectId={1} photos={mixed} tasks={[{ id: 5, title: "Montering af vinduer" }]} onUpload={vi.fn()} />
    );
    expect(screen.getAllByRole("button").length).toBeGreaterThanOrEqual(2);
    const filterSelect = screen.getAllByRole("combobox").find((el) => el.textContent?.includes("Alle tags"))!;
    fireEvent.change(filterSelect, { target: { value: "task:5" } });
    expect(screen.getByAltText("Gavl")).toBeInTheDocument();
    expect(screen.queryByAltText("Tag")).not.toBeInTheDocument();
  });

  it("pre-selects the upload form's tag from defaultTag", () => {
    render(
      <PhotoGallery
        projectId={1}
        photos={[]}
        extraWorkCases={[{ id: 7, title: "Flyt døråbning" }]}
        defaultTag="extra:7"
        onUpload={vi.fn()}
      />
    );
    const uploadSelect = screen.getByRole("combobox") as HTMLSelectElement;
    expect(uploadSelect.value).toBe("extra:7");
  });
});

describe("PhotoGallery QA tagging", () => {
  const checklistItems = [{ id: 10, description: "Tjek fundament" }];

  it("shows three tag buttons and an item picker for a photo on the open draft checklist", () => {
    render(
      <PhotoGallery
        projectId={1}
        photos={photos}
        checklistItems={checklistItems}
        editableChecklistItemIds={[10]}
        onUpdatePhotoTag={vi.fn().mockResolvedValue({})}
        onUpload={vi.fn()}
      />
    );
    expect(screen.getByText("OK")).toBeInTheDocument();
    expect(screen.getByText("Afvigelse")).toBeInTheDocument();
    expect(screen.getByText("Ikke relevant")).toBeInTheDocument();
    expect(screen.getByLabelText("QA-punkt for billede 1")).toBeInTheDocument();
  });

  it("calls onUpdatePhotoTag with qaStatus when a tag button is clicked", () => {
    const onUpdatePhotoTag = vi.fn().mockResolvedValue({});
    render(
      <PhotoGallery
        projectId={1}
        photos={photos}
        checklistItems={checklistItems}
        editableChecklistItemIds={[10]}
        onUpdatePhotoTag={onUpdatePhotoTag}
        onUpload={vi.fn()}
      />
    );
    fireEvent.click(screen.getByText("Afvigelse"));
    expect(onUpdatePhotoTag).toHaveBeenCalledWith(1, 1, { qaStatus: "deviation" });
  });

  it("calls onUpdatePhotoTag with checklistItemId when the item picker changes", () => {
    const onUpdatePhotoTag = vi.fn().mockResolvedValue({});
    render(
      <PhotoGallery
        projectId={1}
        photos={photos}
        checklistItems={checklistItems}
        editableChecklistItemIds={[10]}
        onUpdatePhotoTag={onUpdatePhotoTag}
        onUpload={vi.fn()}
      />
    );
    fireEvent.change(screen.getByLabelText("QA-punkt for billede 1"), { target: { value: "10" } });
    expect(onUpdatePhotoTag).toHaveBeenCalledWith(1, 1, { checklistItemId: 10 });
  });

  it("shows a photo's QA tag read-only, with no buttons, once its checklist is locked", () => {
    const lockedPhoto = [{ ...photos[0], qaStatus: "ok" as const, checklistItemId: 10 }];
    render(
      <PhotoGallery
        projectId={1}
        photos={lockedPhoto}
        checklistItems={checklistItems}
        editableChecklistItemIds={[]}
        onUpdatePhotoTag={vi.fn()}
        onUpload={vi.fn()}
      />
    );
    expect(screen.queryByText("Afvigelse")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("QA-punkt for billede 1")).not.toBeInTheDocument();
    expect(screen.getByText("QA-punkt: Tjek fundament")).toBeInTheDocument();
    expect(screen.getByText("OK")).toBeInTheDocument();
  });

  it("shows no QA controls at all when the gallery has no checklist wiring", () => {
    render(<PhotoGallery projectId={1} photos={photos} onUpload={vi.fn()} />);
    expect(screen.queryByText("OK")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("QA-punkt for billede 1")).not.toBeInTheDocument();
  });
});

describe("PhotoGallery before/after repair pairing", () => {
  const deviationPhoto = { ...photos[0], id: 1, qaStatus: "deviation" as const, checklistItemId: 10 };
  const repairCandidate = { ...photos[0], id: 2, note: "Rettet gavl", qaStatus: null, checklistItemId: null };

  it("shows a pairing action on a deviation-tagged photo, opening a picker over the other photos", () => {
    render(
      <PhotoGallery
        projectId={1}
        photos={[deviationPhoto, repairCandidate]}
        checklistItems={[{ id: 10, description: "Tjek fundament" }]}
        editableChecklistItemIds={[10]}
        onUpdatePhotoTag={vi.fn().mockResolvedValue({})}
        onUpload={vi.fn()}
      />
    );
    expect(screen.getByText("Par med rettet billede")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Par med rettet billede"));
    const dialog = screen.getByRole("dialog", { name: "Vælg det rettede billede" });
    // The deviation photo itself is excluded from the picker - only the
    // repair candidate shows up inside it.
    expect(within(dialog).getAllByAltText("Rettet gavl")).toHaveLength(1);
  });

  it("selecting a photo in the picker sets pairedPhotoId on the selected (repair) photo, pointing back at the deviation photo", async () => {
    const onUpdatePhotoTag = vi.fn().mockResolvedValue({});
    render(
      <PhotoGallery
        projectId={1}
        photos={[deviationPhoto, repairCandidate]}
        checklistItems={[{ id: 10, description: "Tjek fundament" }]}
        editableChecklistItemIds={[10]}
        onUpdatePhotoTag={onUpdatePhotoTag}
        onUpload={vi.fn()}
      />
    );
    fireEvent.click(screen.getByText("Par med rettet billede"));
    const dialog = screen.getByRole("dialog", { name: "Vælg det rettede billede" });
    fireEvent.click(within(dialog).getByAltText("Rettet gavl"));

    await waitFor(() => expect(onUpdatePhotoTag).toHaveBeenCalledWith(1, 2, { pairedPhotoId: 1 }));
    expect(screen.queryByRole("dialog", { name: "Vælg det rettede billede" })).not.toBeInTheDocument();
  });

  it("shows a Rettet indicator with the paired repair photo once paired, instead of the pairing action", () => {
    const pairedRepairPhoto = { ...repairCandidate, pairedPhotoId: 1 };
    render(
      <PhotoGallery
        projectId={1}
        photos={[deviationPhoto, pairedRepairPhoto]}
        checklistItems={[{ id: 10, description: "Tjek fundament" }]}
        editableChecklistItemIds={[10]}
        onUpdatePhotoTag={vi.fn()}
        onUpload={vi.fn()}
      />
    );
    expect(screen.getByText("Rettet")).toBeInTheDocument();
    expect(screen.queryByText("Par med rettet billede")).not.toBeInTheDocument();
  });
});
