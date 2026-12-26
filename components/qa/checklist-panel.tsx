"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/components/ui/toast";

type ChecklistStatus = "draft" | "sent" | "signed";

export type ChecklistPanelChecklist = {
  id: number;
  version: number;
  status: ChecklistStatus;
  accessToken: string | null;
  signedAt: Date | null;
  signedByName: string | null;
};

export type ChecklistPanelItem = {
  id: number;
  description: string;
  taggedPhotoCount: number;
};

type ActionResult<T> = { data?: T; error?: string };

export function ChecklistPanel({
  projectId,
  checklist,
  items,
  onCreateChecklist,
  onAddItem,
  onSendChecklist,
  onDraftItems,
}: {
  projectId: number;
  checklist: ChecklistPanelChecklist | null;
  items: ChecklistPanelItem[];
  onCreateChecklist: (projectId: number) => Promise<ActionResult<unknown>>;
  onAddItem: (projectId: number, checklistId: number, description: string) => Promise<ActionResult<unknown>>;
  onSendChecklist: (projectId: number, checklistId: number) => Promise<ActionResult<unknown>>;
  onDraftItems: (projectId: number) => Promise<{ data?: { description: string }[]; noQuote?: true; error?: string }>;
}) {
  const router = useRouter();
  const { showToast } = useToast();
  const [newItem, setNewItem] = useState("");
  const [busy, setBusy] = useState(false);
  const [noQuoteMessage, setNoQuoteMessage] = useState(false);

  async function handleCreateChecklist() {
    setBusy(true);
    const result = await onCreateChecklist(projectId);
    setBusy(false);
    if (result.error) {
      showToast(result.error, "error");
      return;
    }
    router.refresh();
  }

  async function handleAddItem() {
    const description = newItem.trim();
    if (!description || !checklist) return;
    setBusy(true);
    const result = await onAddItem(projectId, checklist.id, description);
    setBusy(false);
    if (result.error) {
      showToast(result.error, "error");
      return;
    }
    setNewItem("");
    router.refresh();
  }

  async function handleDraftItems() {
    if (!checklist) return;
    setBusy(true);
    setNoQuoteMessage(false);
    const result = await onDraftItems(projectId);
    if (result.error) {
      setBusy(false);
      showToast(result.error, "error");
      return;
    }
    if (result.noQuote) {
      setBusy(false);
      setNoQuoteMessage(true);
      return;
    }
    for (const draftedItem of result.data ?? []) {
      await onAddItem(projectId, checklist.id, draftedItem.description);
    }
    setBusy(false);
    router.refresh();
  }

  async function handleSend() {
    if (!checklist) return;
    setBusy(true);
    const result = await onSendChecklist(projectId, checklist.id);
    setBusy(false);
    if (result.error) {
      showToast(result.error, "error");
      return;
    }
    router.refresh();
  }

  async function handleCopyLink() {
    if (!checklist?.accessToken) return;
    const link = `${window.location.origin}/qa-underskrift/${checklist.accessToken}`;
    await navigator.clipboard.writeText(link);
    showToast("Link kopieret");
  }

  if (!checklist) {
    return (
      <div className="bg-surface-container-lowest border border-surface-variant rounded-xl p-4 space-y-3">
        <h3 className="font-title-lg text-title-lg text-on-surface">Kvalitetssikring</h3>
        <p className="font-body-md text-body-md text-on-surface-variant">Der er endnu ikke oprettet en kvalitetssikringsrapport for dette projekt.</p>
        <Button onClick={handleCreateChecklist} disabled={busy}>
          Opret kvalitetssikringsrapport
        </Button>
      </div>
    );
  }

  const missingItems = items.filter((item) => item.taggedPhotoCount === 0);
  const isDraft = checklist.status === "draft";

  return (
    <div className="bg-surface-container-lowest border border-surface-variant rounded-xl p-4 space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="font-title-lg text-title-lg text-on-surface">Kvalitetssikring &middot; version {checklist.version}</h3>
        <Badge variant={checklist.status === "signed" ? "success" : checklist.status === "sent" ? "primary" : "neutral"}>
          {checklist.status === "draft" ? "Kladde" : checklist.status === "sent" ? "Sendt" : "Underskrevet"}
        </Badge>
      </div>

      {items.length === 0 ? (
        <p className="font-body-md text-body-md text-on-surface-variant">Ingen punkter endnu.</p>
      ) : (
        <ul className="space-y-2">
          {items.map((item) => (
            <li key={item.id} className="flex items-center justify-between gap-2 border-b border-outline-variant pb-2">
              <span className="font-body-md text-body-md text-on-surface">{item.description}</span>
              {item.taggedPhotoCount === 0 ? (
                <Badge variant="error">Mangler billede</Badge>
              ) : (
                <Badge variant="neutral">{item.taggedPhotoCount} billede(r)</Badge>
              )}
            </li>
          ))}
        </ul>
      )}

      {isDraft && (
        <>
          <div className="flex gap-2">
            <Input
              value={newItem}
              onChange={(e) => setNewItem(e.target.value)}
              placeholder="Nyt punkt"
              className="flex-1"
              disabled={busy}
            />
            <Button variant="secondary" onClick={handleAddItem} disabled={busy || !newItem.trim()}>
              Tilføj punkt
            </Button>
          </div>

          {items.length === 0 && (
            <div className="space-y-2">
              <Button variant="secondary" onClick={handleDraftItems} disabled={busy}>
                Generér med AI
              </Button>
              {noQuoteMessage && (
                <p className="font-body-md text-body-md text-on-surface-variant">
                  Dette projekt har intet tilbud at generere ud fra. Tilføj punkter manuelt i stedet.
                </p>
              )}
            </div>
          )}

          <div className="space-y-1">
            {missingItems.length > 0 && (
              <p className="font-body-md text-body-md text-error">
                {missingItems.length} punkt(er) mangler billeder: {missingItems.map((i) => i.description).join(", ")}
              </p>
            )}
            <Button onClick={handleSend} disabled={busy || items.length === 0 || missingItems.length > 0}>
              Send rapport
            </Button>
          </div>
        </>
      )}

      {checklist.status === "sent" && checklist.accessToken && (
        <div className="space-y-2">
          <p className="font-body-md text-body-md text-on-surface-variant">Del dette link med kunden, så de kan underskrive rapporten:</p>
          <div className="flex gap-2">
            <Input readOnly value={`${typeof window !== "undefined" ? window.location.origin : ""}/qa-underskrift/${checklist.accessToken}`} className="flex-1" />
            <Button variant="secondary" onClick={handleCopyLink}>
              Kopiér link
            </Button>
          </div>
        </div>
      )}

      {checklist.status === "signed" && (
        <p className="font-body-md text-body-md text-on-surface">
          Underskrevet{checklist.signedByName ? ` af ${checklist.signedByName}` : ""}
          {checklist.signedAt ? ` den ${new Intl.DateTimeFormat("da-DK", { dateStyle: "long", timeZone: "Europe/Copenhagen" }).format(checklist.signedAt)}` : ""}.
        </p>
      )}
    </div>
  );
}
