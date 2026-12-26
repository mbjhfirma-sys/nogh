import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

const refreshMock = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: refreshMock }) }));
const showToastMock = vi.fn();
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ showToast: showToastMock }) }));

import { ChecklistPanel, type ChecklistPanelItem } from "./checklist-panel";

beforeEach(() => {
  refreshMock.mockReset();
  showToastMock.mockReset();
});

describe("ChecklistPanel with no checklist yet", () => {
  it("offers to create one, and refreshes on success", async () => {
    const onCreateChecklist = vi.fn().mockResolvedValue({ data: {} });
    render(
      <ChecklistPanel
        projectId={1}
        checklist={null}
        items={[]}
        onCreateChecklist={onCreateChecklist}
        onAddItem={vi.fn()}
        onSendChecklist={vi.fn()}
        onDraftItems={vi.fn()}
      />
    );

    fireEvent.click(screen.getByText("Opret kvalitetssikringsrapport"));
    await waitFor(() => expect(onCreateChecklist).toHaveBeenCalledWith(1));
    await waitFor(() => expect(refreshMock).toHaveBeenCalledTimes(1));
  });
});

describe("ChecklistPanel with an empty draft", () => {
  it("shows a Generér med AI button", () => {
    render(
      <ChecklistPanel
        projectId={1}
        checklist={{ id: 5, version: 1, status: "draft", accessToken: null, signedAt: null, signedByName: null }}
        items={[]}
        onCreateChecklist={vi.fn()}
        onAddItem={vi.fn()}
        onSendChecklist={vi.fn()}
        onDraftItems={vi.fn()}
      />
    );
    expect(screen.getByText("Generér med AI")).toBeInTheDocument();
  });

  it("shows the no-quote message instead of a generic empty state when the drafter returns noQuote", async () => {
    const onDraftItems = vi.fn().mockResolvedValue({ noQuote: true });
    render(
      <ChecklistPanel
        projectId={1}
        checklist={{ id: 5, version: 1, status: "draft", accessToken: null, signedAt: null, signedByName: null }}
        items={[]}
        onCreateChecklist={vi.fn()}
        onAddItem={vi.fn()}
        onSendChecklist={vi.fn()}
        onDraftItems={onDraftItems}
      />
    );
    fireEvent.click(screen.getByText("Generér med AI"));
    await waitFor(() => expect(screen.getByText(/intet tilbud at generere ud fra/)).toBeInTheDocument());
  });

  it("adds every drafted item via onAddItem and refreshes", async () => {
    const onDraftItems = vi.fn().mockResolvedValue({ data: [{ description: "Tjek fundament" }, { description: "Tjek tag" }] });
    const onAddItem = vi.fn().mockResolvedValue({ data: {} });
    render(
      <ChecklistPanel
        projectId={1}
        checklist={{ id: 5, version: 1, status: "draft", accessToken: null, signedAt: null, signedByName: null }}
        items={[]}
        onCreateChecklist={vi.fn()}
        onAddItem={onAddItem}
        onSendChecklist={vi.fn()}
        onDraftItems={onDraftItems}
      />
    );
    fireEvent.click(screen.getByText("Generér med AI"));
    await waitFor(() => expect(onAddItem).toHaveBeenCalledTimes(2));
    expect(onAddItem).toHaveBeenCalledWith(1, 5, "Tjek fundament");
    expect(onAddItem).toHaveBeenCalledWith(1, 5, "Tjek tag");
    await waitFor(() => expect(refreshMock).toHaveBeenCalledTimes(1));
  });
});

describe("ChecklistPanel send enforcement", () => {
  const checklist = { id: 5, version: 1, status: "draft" as const, accessToken: null, signedAt: null, signedByName: null };

  it("disables Send rapport and names the item while any item lacks a tagged photo", () => {
    const items: ChecklistPanelItem[] = [{ id: 1, description: "Tjek fundament", taggedPhotoCount: 0 }];
    render(
      <ChecklistPanel
        projectId={1}
        checklist={checklist}
        items={items}
        onCreateChecklist={vi.fn()}
        onAddItem={vi.fn()}
        onSendChecklist={vi.fn()}
        onDraftItems={vi.fn()}
      />
    );
    expect(screen.getAllByText(/Tjek fundament/).length).toBeGreaterThan(0);
    expect(screen.getByText("Send rapport")).toBeDisabled();
  });

  it("enables Send rapport once every item has a tagged photo, and calls onSendChecklist", async () => {
    const items: ChecklistPanelItem[] = [{ id: 1, description: "Tjek fundament", taggedPhotoCount: 2 }];
    const onSendChecklist = vi.fn().mockResolvedValue({ data: {} });
    render(
      <ChecklistPanel
        projectId={1}
        checklist={checklist}
        items={items}
        onCreateChecklist={vi.fn()}
        onAddItem={vi.fn()}
        onSendChecklist={onSendChecklist}
        onDraftItems={vi.fn()}
      />
    );
    const sendButton = screen.getByText("Send rapport");
    expect(sendButton).not.toBeDisabled();
    fireEvent.click(sendButton);
    await waitFor(() => expect(onSendChecklist).toHaveBeenCalledWith(1, 5));
    await waitFor(() => expect(refreshMock).toHaveBeenCalledTimes(1));
  });
});

describe("ChecklistPanel sent/signed states", () => {
  it("shows a copyable sign link for a sent checklist, and no add-item form", () => {
    render(
      <ChecklistPanel
        projectId={1}
        checklist={{ id: 5, version: 1, status: "sent", accessToken: "tok-abc", signedAt: null, signedByName: null }}
        items={[{ id: 1, description: "Tjek fundament", taggedPhotoCount: 1 }]}
        onCreateChecklist={vi.fn()}
        onAddItem={vi.fn()}
        onSendChecklist={vi.fn()}
        onDraftItems={vi.fn()}
      />
    );
    expect(screen.getByText("Kopiér link")).toBeInTheDocument();
    expect(screen.getByDisplayValue(/\/qa-underskrift\/tok-abc$/)).toBeInTheDocument();
    expect(screen.queryByPlaceholderText("Nyt punkt")).not.toBeInTheDocument();
  });

  it("shows who signed and when for a signed checklist", () => {
    render(
      <ChecklistPanel
        projectId={1}
        checklist={{
          id: 5,
          version: 1,
          status: "signed",
          accessToken: "tok-abc",
          signedAt: new Date("2026-12-20T10:00:00Z"),
          signedByName: "Kunde Navn",
        }}
        items={[{ id: 1, description: "Tjek fundament", taggedPhotoCount: 1 }]}
        onCreateChecklist={vi.fn()}
        onAddItem={vi.fn()}
        onSendChecklist={vi.fn()}
        onDraftItems={vi.fn()}
      />
    );
    expect(screen.getByText(/Underskrevet af Kunde Navn den/)).toBeInTheDocument();
  });
});
