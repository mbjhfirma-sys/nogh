// jsdom has no native IndexedDB - the offline branch below goes through the
// real lib/offline-queue.ts (not mocked), same reasoning as
// components/carpenter/tally-card.test.tsx.
import "fake-indexeddb/auto";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { clearQueue, listQueueEntries, retryQueueEntry } from "@/lib/offline-queue";
import { OfflinePhotoGallery, buildPhotoFormData } from "./offline-photo-gallery";
import { uploadPhotoAction } from "@/app/(carpenter)/mine-projekter/[id]/kvalitetssikring/actions";
import { PhotoGallery } from "@/components/projects/photo-gallery";

vi.mock("@/app/(carpenter)/mine-projekter/[id]/kvalitetssikring/actions", () => ({
  uploadPhotoAction: vi.fn().mockResolvedValue(undefined),
}));

// Stands in for the real PhotoGallery's own upload form (already covered,
// separately, by components/projects/photo-gallery.test.tsx) so this file
// can drive OfflinePhotoGallery's own handleUpload logic directly with a
// known FormData, rather than fighting jsdom/React 19's form-action
// submission quirks (a <form action={fn}> submit isn't reliably dispatched
// by fireEvent.click in this test environment).
let filesToUpload: File[] = [];
vi.mock("@/components/projects/photo-gallery", () => ({
  PhotoGallery: vi.fn(),
}));

function triggerUpload(projectId: number, note: string | null = null, tag: string | null = null) {
  const formData = new FormData();
  for (const file of filesToUpload) formData.append("file", file);
  if (note) formData.append("note", note);
  if (tag) formData.append("tag", tag);
  const onUpload = vi.mocked(PhotoGallery).mock.calls.at(-1)![0].onUpload;
  return onUpload(projectId, formData);
}

function setOnline(value: boolean) {
  Object.defineProperty(navigator, "onLine", { value, configurable: true });
}

afterEach(async () => {
  cleanup();
  vi.clearAllMocks();
  setOnline(true);
  filesToUpload = [];
  await clearQueue();
});

describe("OfflinePhotoGallery", () => {
  it("uploads all selected files in one combined call when online", async () => {
    setOnline(true);
    render(<OfflinePhotoGallery projectId={7} photos={[]} />);
    filesToUpload = [
      new File(["a"], "a.jpg", { type: "image/jpeg" }),
      new File(["b"], "b.jpg", { type: "image/jpeg" }),
    ];

    await triggerUpload(7);

    expect(uploadPhotoAction).toHaveBeenCalledTimes(1);
    const [calledProjectId, formData] = vi.mocked(uploadPhotoAction).mock.calls[0];
    expect(calledProjectId).toBe(7);
    expect((formData as FormData).getAll("file")).toHaveLength(2);
  });

  it("queues one entry per file when offline, not one entry for the whole batch", async () => {
    setOnline(false);
    render(<OfflinePhotoGallery projectId={8} photos={[]} />);
    filesToUpload = [
      new File(["a"], "a.jpg", { type: "image/jpeg" }),
      new File(["b"], "b.jpg", { type: "image/jpeg" }),
      new File(["c"], "c.jpg", { type: "image/jpeg" }),
    ];

    await triggerUpload(8);

    const entries = await listQueueEntries();
    expect(entries).toHaveLength(3);
    expect(entries.every((e) => e.type === "uploadPhoto")).toBe(true);
    expect(uploadPhotoAction).not.toHaveBeenCalled();
  });

  it("a queued multi-photo batch's entries can each be retried independently, so retrying one failed file never resubmits a sibling that already succeeded and was removed", async () => {
    setOnline(false);
    render(<OfflinePhotoGallery projectId={9} photos={[]} />);
    filesToUpload = [
      new File(["a"], "a.jpg", { type: "image/jpeg" }),
      new File(["b"], "b.jpg", { type: "image/jpeg" }),
    ];
    await triggerUpload(9);
    const [entryA, entryB] = await listQueueEntries();

    const handlers = {
      uploadPhoto: async (payload: unknown) => {
        const { projectId, file, note, tag } = payload as { projectId: number; file: File; note: string | null; tag: string | null };
        await uploadPhotoAction(projectId, buildPhotoFormData({ files: [file], note, tag }));
      },
    };

    // Simulates entry B already having succeeded and been removed by an
    // earlier drain, before entry A is retried - the scenario the old
    // whole-batch payload shape could never represent correctly (a retry of
    // either one used to resubmit every file in the original batch).
    await retryQueueEntry(entryB.id, handlers);
    vi.mocked(uploadPhotoAction).mockClear();
    const result = await retryQueueEntry(entryA.id, handlers);

    expect(result).toEqual({ ok: true });
    expect(uploadPhotoAction).toHaveBeenCalledTimes(1);
    const [, formData] = vi.mocked(uploadPhotoAction).mock.calls[0];
    expect((formData as FormData).getAll("file")).toHaveLength(1);
  });

  describe("idempotencyKey (final-review finding I3)", () => {
    it("gives each queued file its own idempotencyKey", async () => {
      setOnline(false);
      render(<OfflinePhotoGallery projectId={10} photos={[]} />);
      filesToUpload = [new File(["a"], "a.jpg", { type: "image/jpeg" }), new File(["b"], "b.jpg", { type: "image/jpeg" })];

      await triggerUpload(10);

      const entries = await listQueueEntries();
      const keys = entries.map((e) => (e.payload as { idempotencyKey: string }).idempotencyKey);
      expect(keys.every((k) => typeof k === "string" && k.length > 0)).toBe(true);
      expect(new Set(keys).size).toBe(2);
    });

    it("forwards the same idempotencyKey to uploadPhotoAction on every retry of one entry", async () => {
      setOnline(false);
      render(<OfflinePhotoGallery projectId={11} photos={[]} />);
      filesToUpload = [new File(["a"], "a.jpg", { type: "image/jpeg" })];
      await triggerUpload(11);
      const [entry] = await listQueueEntries();

      const handlers = {
        uploadPhoto: async (payload: unknown) => {
          const { projectId, file, note, tag, idempotencyKey } = payload as {
            projectId: number;
            file: File;
            note: string | null;
            tag: string | null;
            idempotencyKey: string;
          };
          await uploadPhotoAction(projectId, buildPhotoFormData({ files: [file], note, tag, idempotencyKey }));
        },
      };
      vi.mocked(uploadPhotoAction).mockRejectedValueOnce(new Error("lost response"));
      await retryQueueEntry(entry.id, handlers);
      await retryQueueEntry(entry.id, handlers);

      const keys = vi.mocked(uploadPhotoAction).mock.calls.map(([, formData]) => (formData as FormData).get("idempotencyKey"));
      expect(keys[0]).toBe(keys[1]);
      expect(keys[0]).toBeTruthy();
    });
  });
});
