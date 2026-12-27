"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { createApiKeyAction, revokeApiKeyAction } from "@/app/(owner)/indstillinger/integrationer/actions";

interface ApiKey {
  id: number;
  name: string;
  keyPrefix: string;
  createdAt: Date;
  revokedAt: Date | null;
}

const DATE_FORMAT = new Intl.DateTimeFormat("da-DK", { dateStyle: "medium", timeZone: "Europe/Copenhagen" });

function CreateApiKeyDialog() {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [rawKey, setRawKey] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [isPending, startTransition] = useTransition();
  const router = useRouter();
  const { showToast } = useToast();

  function reset() {
    setName("");
    setError(null);
    setRawKey(null);
    setConfirmed(false);
  }

  function handleCreate() {
    startTransition(async () => {
      const result = await createApiKeyAction(name);
      if (result.error || !result.rawKey) {
        setError(result.error ?? "Kunne ikke oprette nøgle");
        return;
      }
      setError(null);
      setRawKey(result.rawKey);
      router.refresh();
    });
  }

  async function handleCopy() {
    if (!rawKey) return;
    await navigator.clipboard.writeText(rawKey);
    showToast("Nøgle kopieret");
  }

  function handleClose() {
    setOpen(false);
    reset();
  }

  return (
    <>
      <Button type="button" onClick={() => setOpen(true)}>
        Opret ny nøgle
      </Button>
      {open && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-surface-container-lowest rounded-xl p-container-padding w-full max-w-md space-y-4">
            {!rawKey ? (
              <>
                <h3 className="font-headline-md text-headline-md text-on-surface">Opret ny nøgle</h3>
                <div>
                  <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Navn</label>
                  <Input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Fx Zapier eller internt script"
                    autoFocus
                  />
                </div>
                {error && <p className="font-body-md text-body-md text-error">{error}</p>}
                <div className="flex justify-end gap-2 pt-2">
                  <Button type="button" variant="secondary" onClick={handleClose}>
                    Annuller
                  </Button>
                  <Button type="button" disabled={isPending || name.trim().length === 0} onClick={handleCreate}>
                    {isPending ? "Opretter…" : "Opret"}
                  </Button>
                </div>
              </>
            ) : (
              <>
                <h3 className="font-headline-md text-headline-md text-on-surface">Nøgle oprettet</h3>
                <p className="font-body-md text-body-md text-on-surface-variant">
                  Gem nøglen et sikkert sted nu - den vises ikke igen.
                </p>
                <div className="flex gap-2">
                  <pre className="flex-1 font-body-md text-[12px] text-on-surface bg-surface-container-low border border-outline-variant rounded-lg px-3 py-2 overflow-x-auto whitespace-pre-wrap break-all">
                    {rawKey}
                  </pre>
                  <Button type="button" variant="secondary" onClick={handleCopy}>
                    Kopiér
                  </Button>
                </div>
                <label className="flex items-center gap-2 font-body-md text-body-md text-on-surface">
                  <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
                  Jeg har gemt nøglen
                </label>
                <div className="flex justify-end pt-2">
                  <Button type="button" disabled={!confirmed} onClick={handleClose}>
                    Luk
                  </Button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}

export function ApiKeysPanel({ apiKeys }: { apiKeys: ApiKey[] }) {
  const [pendingId, setPendingId] = useState<number | null>(null);
  const [, startTransition] = useTransition();
  const router = useRouter();
  const { showToast } = useToast();

  function handleRevoke(id: number) {
    setPendingId(id);
    startTransition(async () => {
      const result = await revokeApiKeyAction(id);
      if (result.error) {
        showToast(result.error, "error");
      } else {
        showToast("Nøgle tilbagekaldt");
        router.refresh();
      }
      setPendingId(null);
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h4 className="font-title-lg text-title-lg text-on-surface">API-nøgler</h4>
        <CreateApiKeyDialog />
      </div>

      {apiKeys.length === 0 ? (
        <p className="font-body-md text-body-md text-on-surface-variant">Ingen API-nøgler oprettet endnu.</p>
      ) : (
        <div className="bg-surface-container-lowest rounded-xl border border-surface-variant divide-y divide-surface-variant">
          {apiKeys.map((key) => (
            <div key={key.id} className="flex items-center gap-3 p-4">
              <div className="flex-1 min-w-0">
                <p className="font-body-md text-body-md text-on-surface font-medium">{key.name}</p>
                <p className="font-label-md text-label-md text-on-surface-variant">
                  {key.keyPrefix}… · Oprettet {DATE_FORMAT.format(key.createdAt)}
                </p>
              </div>
              {key.revokedAt ? (
                <span className="font-label-md text-label-md text-on-surface-variant shrink-0">Tilbagekaldt</span>
              ) : (
                <Button
                  type="button"
                  variant="danger"
                  disabled={pendingId === key.id}
                  onClick={() => handleRevoke(key.id)}
                  className="shrink-0"
                >
                  Tilbagekald
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
