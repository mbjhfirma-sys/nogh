import { describe, it, expect, vi, beforeEach } from "vitest";

// Same rationale as app/(owner)/henvendelser/actions.test.ts: this codebase
// has no established precedent for unit-testing actions.ts files against a
// real DB, so every external dependency is mocked for a deterministic,
// environment-independent test.
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/realtime", () => ({ notifyChange: vi.fn() }));
vi.mock("@/lib/data/session", () => ({
  requireOwnerSession: vi.fn().mockResolvedValue({ user: { id: 1, role: "owner", organizationId: 7 } }),
}));
vi.mock("@/lib/data/photos", () => ({
  createProjectPhoto: vi.fn(),
  updatePhotoTag: vi.fn(),
}));
vi.mock("@/lib/data/qa-checklists", () => ({
  createQaChecklist: vi.fn(),
  addChecklistItem: vi.fn(),
  sendQaChecklist: vi.fn(),
}));
vi.mock("@/lib/ai/qa-checklist-draft", () => ({
  draftQaChecklistItems: vi.fn(),
}));

import {
  createQaChecklistAction,
  addChecklistItemAction,
  sendQaChecklistAction,
  draftQaChecklistItemsAction,
  updatePhotoTagAction,
} from "./actions";
import { updatePhotoTag } from "@/lib/data/photos";
import { createQaChecklist, addChecklistItem, sendQaChecklist } from "@/lib/data/qa-checklists";
import { draftQaChecklistItems } from "@/lib/ai/qa-checklist-draft";
import type { QaChecklist, QaChecklistItem } from "@/lib/data/qa-checklists";
import type { ProjectPhoto } from "@/lib/data/photos";

const baseChecklist: QaChecklist = {
  id: 1,
  organizationId: 7,
  projectId: 42,
  version: 1,
  status: "draft",
  accessToken: null,
  sentAt: null,
  signedAt: null,
  signedByName: null,
  signedByIp: null,
  createdAt: new Date(),
};

const baseItem: QaChecklistItem = {
  id: 1,
  organizationId: 7,
  checklistId: 1,
  description: "Tjek fundament",
  position: 0,
  createdAt: new Date(),
};

const basePhoto: ProjectPhoto = {
  id: 1,
  organizationId: 7,
  projectId: 42,
  userId: 1,
  blobUrl: "https://example/a.jpg",
  note: null,
  createdAt: new Date(),
  taskId: null,
  extraWorkCaseId: null,
  qaStatus: "ok",
  checklistItemId: 1,
  pairedPhotoId: null,
  idempotencyKey: null,
};

beforeEach(() => {
  vi.mocked(createQaChecklist).mockReset();
  vi.mocked(addChecklistItem).mockReset();
  vi.mocked(sendQaChecklist).mockReset();
  vi.mocked(draftQaChecklistItems).mockReset();
  vi.mocked(updatePhotoTag).mockReset();
});

describe("createQaChecklistAction", () => {
  it("returns the created checklist on success", async () => {
    vi.mocked(createQaChecklist).mockResolvedValue(baseChecklist);
    const result = await createQaChecklistAction(42);
    expect(result).toEqual({ data: baseChecklist });
  });

  it("returns the error message when one already exists", async () => {
    vi.mocked(createQaChecklist).mockRejectedValue(new Error("Der findes allerede en åben kvalitetssikringsrapport for dette projekt"));
    const result = await createQaChecklistAction(42);
    expect(result.error).toBe("Der findes allerede en åben kvalitetssikringsrapport for dette projekt");
  });
});

describe("addChecklistItemAction", () => {
  it("returns the created item on success", async () => {
    vi.mocked(addChecklistItem).mockResolvedValue(baseItem);
    const result = await addChecklistItemAction(42, 1, "Tjek fundament");
    expect(result).toEqual({ data: baseItem });
  });

  it("returns the locked-checklist error", async () => {
    vi.mocked(addChecklistItem).mockRejectedValue(new Error("Kun kladder kan redigeres"));
    const result = await addChecklistItemAction(42, 1, "Tjek fundament");
    expect(result.error).toBe("Kun kladder kan redigeres");
  });
});

describe("sendQaChecklistAction", () => {
  it("returns the sent checklist on success", async () => {
    vi.mocked(sendQaChecklist).mockResolvedValue({ ...baseChecklist, status: "sent", accessToken: "tok" });
    const result = await sendQaChecklistAction(42, 1);
    expect(result.data?.status).toBe("sent");
  });

  it("returns the missing-photo error naming the item", async () => {
    vi.mocked(sendQaChecklist).mockRejectedValue(new Error("Følgende punkter mangler billeder: Tjek fundament"));
    const result = await sendQaChecklistAction(42, 1);
    expect(result.error).toBe("Følgende punkter mangler billeder: Tjek fundament");
  });
});

describe("draftQaChecklistItemsAction", () => {
  it("returns the drafted items on success", async () => {
    vi.mocked(draftQaChecklistItems).mockResolvedValue([{ description: "Tjek fundament" }]);
    const result = await draftQaChecklistItemsAction(42);
    expect(result.data).toEqual([{ description: "Tjek fundament" }]);
  });

  it("returns noQuote when the project has no originating quote", async () => {
    vi.mocked(draftQaChecklistItems).mockResolvedValue({ noQuote: true });
    const result = await draftQaChecklistItemsAction(42);
    expect(result.noQuote).toBe(true);
  });

  it("returns the configuration error when unconfigured", async () => {
    vi.mocked(draftQaChecklistItems).mockRejectedValue(new Error("AI-generering er ikke konfigureret (mangler ANTHROPIC_API_KEY)"));
    const result = await draftQaChecklistItemsAction(42);
    expect(result.error).toBe("AI-generering er ikke konfigureret (mangler ANTHROPIC_API_KEY)");
  });
});

describe("updatePhotoTagAction", () => {
  it("returns the tagged photo on success", async () => {
    vi.mocked(updatePhotoTag).mockResolvedValue(basePhoto);
    const result = await updatePhotoTagAction(42, 1, { qaStatus: "ok" });
    expect(result).toEqual({ data: basePhoto });
  });

  it("returns the locked-checklist error", async () => {
    vi.mocked(updatePhotoTag).mockRejectedValue(new Error("Kun kladder kan redigeres"));
    const result = await updatePhotoTagAction(42, 1, { qaStatus: "ok" });
    expect(result.error).toBe("Kun kladder kan redigeres");
  });
});
