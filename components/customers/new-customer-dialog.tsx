"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { createCustomerAction, lookupCvrAction } from "@/app/(owner)/kunder/actions";

export function NewCustomerDialog() {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [type, setType] = useState<"private" | "business">("private");
  const [name, setName] = useState("");
  const [cvr, setCvr] = useState("");
  const [lookupPending, setLookupPending] = useState(false);
  const [lookupMessage, setLookupMessage] = useState<string | null>(null);
  const [lookedUpAddress, setLookedUpAddress] = useState<string | null>(null);
  const { showToast } = useToast();

  function reset() {
    setError(null);
    setType("private");
    setName("");
    setCvr("");
    setLookupMessage(null);
    setLookedUpAddress(null);
  }

  function handleCvrChange(value: string) {
    setCvr(value);
    // The looked-up address belongs to the previous CVR, and would otherwise be
    // saved on this customer.
    setLookupMessage(null);
    setLookedUpAddress(null);
  }

  async function handleLookup() {
    const trimmed = cvr.trim();
    if (!trimmed) return;
    setLookupPending(true);
    setLookupMessage(null);
    try {
      const result = await lookupCvrAction(trimmed);
      if (result.error) {
        setLookedUpAddress(null);
        setLookupMessage(result.error);
      } else if (!result.data) {
        setLookedUpAddress(null);
        setLookupMessage("Ingen virksomhed fundet for dette CVR-nummer");
      } else {
        setName(result.data.name);
        setLookedUpAddress(result.data.address);
        setLookupMessage(`Adresse fundet: ${result.data.address}`);
      }
    } finally {
      setLookupPending(false);
    }
  }

  return (
    <>
      <Button onClick={() => setOpen(true)}>Ny kunde</Button>
      {open && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-surface-container-lowest rounded-xl p-container-padding w-full max-w-md space-y-4">
            <h3 className="font-headline-md text-headline-md text-on-surface">Ny kunde</h3>
            <form
              className="space-y-4"
              action={async (formData) => {
                const result = await createCustomerAction(formData);
                if (result.error) {
                  setError(result.error);
                } else {
                  reset();
                  setOpen(false);
                  showToast("Kunde oprettet");
                }
              }}
            >
              {lookedUpAddress && <input type="hidden" name="lookedUpAddress" value={lookedUpAddress} />}
              <div>
                <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Type</label>
                <div className="flex gap-4">
                  <label className="flex items-center gap-2 font-body-md text-body-md text-on-surface">
                    <input type="radio" name="type" value="private" checked={type === "private"} onChange={() => setType("private")} />
                    Privat
                  </label>
                  <label className="flex items-center gap-2 font-body-md text-body-md text-on-surface">
                    <input type="radio" name="type" value="business" checked={type === "business"} onChange={() => setType("business")} />
                    Erhverv
                  </label>
                </div>
              </div>
              <div>
                <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Navn</label>
                <Input name="name" required value={name} onChange={(e) => setName(e.target.value)} />
              </div>
              <div>
                <label className="block font-label-md text-label-md text-on-surface-variant mb-1">CVR</label>
                <div className="flex gap-2">
                  <Input
                    name="cvr"
                    value={cvr}
                    onChange={(e) => handleCvrChange(e.target.value)}
                    readOnly={lookupPending}
                    maxLength={8}
                  />
                  <Button type="button" variant="secondary" onClick={handleLookup} disabled={lookupPending || !cvr.trim()}>
                    {lookupPending ? "Slår op…" : "Slå op"}
                  </Button>
                </div>
                {lookupMessage && <p className="font-body-md text-[12px] text-on-surface-variant mt-1">{lookupMessage}</p>}
              </div>
              <div>
                <label className="block font-label-md text-label-md text-on-surface-variant mb-1">E-mail</label>
                <Input name="email" type="email" autoCapitalize="none" autoCorrect="off" />
              </div>
              <div>
                <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Telefon</label>
                <Input name="phone" type="tel" />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Rabat %</label>
                  <Input name="discountPercent" type="number" min={0} max={100} step="0.1" />
                </div>
                <div>
                  <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Rabatnote</label>
                  <Input name="discountNote" />
                </div>
              </div>
              <div>
                <label className="block font-label-md text-label-md text-on-surface-variant mb-1">
                  Betalingsbetingelser (dage)
                </label>
                <Input name="paymentTermsDays" type="number" min={1} step="1" defaultValue={14} />
              </div>
              {error && <p className="font-body-md text-body-md text-error">{error}</p>}
              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    reset();
                    setOpen(false);
                  }}
                >
                  Annuller
                </Button>
                <Button type="submit">Opret</Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
