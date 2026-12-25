"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { createProjectAction, listCustomerAddressesAction } from "@/app/(owner)/projekter/actions";
import type { Customer, CustomerAddress } from "@/lib/data/customers";

export function NewProjectDialog({
  parentProjectId,
  label = "blok",
  customers = [],
}: { parentProjectId?: number; label?: string; customers?: Customer[] } = {}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [customerId, setCustomerId] = useState("");
  const [addresses, setAddresses] = useState<CustomerAddress[]>([]);
  const [addressesPending, setAddressesPending] = useState(false);
  const { showToast } = useToast();
  const isPhase = parentProjectId != null;
  const capitalizedLabel = label.charAt(0).toUpperCase() + label.slice(1);

  async function handleCustomerChange(value: string) {
    setCustomerId(value);
    setAddresses([]);
    if (!value) return;
    setAddressesPending(true);
    try {
      const result = await listCustomerAddressesAction(Number(value));
      setAddresses(result.data ?? []);
    } finally {
      setAddressesPending(false);
    }
  }

  function reset() {
    setError(null);
    setCustomerId("");
    setAddresses([]);
  }

  return (
    <>
      <Button onClick={() => setOpen(true)}>{isPhase ? `Tilføj ${label}` : "Nyt projekt"}</Button>
      {open && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-surface-container-lowest rounded-xl p-container-padding w-full max-w-md space-y-4">
            <h3 className="font-headline-md text-headline-md text-on-surface">{isPhase ? `Ny ${label}` : "Nyt projekt"}</h3>
            {isPhase && (
              <p className="font-body-md text-body-md text-on-surface-variant">
                En {label} har sin egen status og team, men hører under dette projekt. Lad adressen stå tom for at
                bruge samme adresse som projektet.
              </p>
            )}
            <form
              className="space-y-4"
              action={async (formData) => {
                const result = await createProjectAction(formData);
                if (result.error) {
                  setError(result.error);
                } else {
                  reset();
                  setOpen(false);
                  showToast(isPhase ? `${capitalizedLabel} oprettet` : "Projekt oprettet");
                }
              }}
            >
              {isPhase && <input type="hidden" name="parentProjectId" value={parentProjectId} />}
              <div>
                <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Navn</label>
                <Input name="name" required />
              </div>
              <div>
                <label className="block font-label-md text-label-md text-on-surface-variant mb-1">
                  Adresse{isPhase && " (valgfri)"}
                </label>
                <Input name="address" required={!isPhase} />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Start</label>
                  <Input name="startDate" type="date" />
                </div>
                <div>
                  <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Slut</label>
                  <Input name="endDate" type="date" />
                </div>
              </div>
              {customers.length > 0 && (
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block font-label-md text-label-md text-on-surface-variant mb-1">
                      Kunde (valgfri)
                    </label>
                    <select
                      name="customerId"
                      value={customerId}
                      onChange={(e) => handleCustomerChange(e.target.value)}
                      className="w-full bg-surface-container-lowest border border-outline-variant rounded-lg px-3 py-2 font-body-md text-body-md text-on-surface focus:outline-none focus:border-primary"
                    >
                      <option value="">Ingen</option>
                      {customers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-label-md text-label-md text-on-surface-variant mb-1">
                      Adresse (valgfri)
                    </label>
                    <select
                      key={customerId}
                      name="customerAddressId"
                      disabled={!customerId || addressesPending}
                      defaultValue=""
                      className="w-full bg-surface-container-lowest border border-outline-variant rounded-lg px-3 py-2 font-body-md text-body-md text-on-surface focus:outline-none focus:border-primary disabled:opacity-50"
                    >
                      <option value="">Ingen</option>
                      {addresses.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.address}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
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
