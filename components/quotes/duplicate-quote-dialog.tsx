"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { listCustomerAddressesAction } from "@/app/(owner)/projekter/actions";
import { duplicateQuoteAction } from "@/app/(owner)/tilbud/actions";
import type { Customer, CustomerAddress } from "@/lib/data/customers";

export function DuplicateQuoteDialog({ quoteId, customers }: { quoteId: number; customers: Customer[] }) {
  const router = useRouter();
  const { showToast } = useToast();
  const [open, setOpen] = useState(false);
  const [customerId, setCustomerId] = useState("");
  const [addressId, setAddressId] = useState("");
  const [addresses, setAddresses] = useState<CustomerAddress[]>([]);
  const [addressesPending, setAddressesPending] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleCustomerChange(value: string) {
    setCustomerId(value);
    setAddressId("");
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
    setAddressId("");
    setAddresses([]);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!customerId) {
      setError("Kunde er påkrævet");
      return;
    }

    setSaving(true);
    setError(null);
    const result = await duplicateQuoteAction(quoteId, Number(customerId), addressId ? Number(addressId) : null);
    setSaving(false);

    if (result.error) {
      setError(result.error);
      showToast(result.error, "error");
      return;
    }
    if (result.data) {
      showToast("Tilbud kopieret");
      reset();
      setOpen(false);
      router.push(`/tilbud/${result.data.id}`);
    }
  }

  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        Kopiér tilbud
      </Button>
      {open && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-surface-container-lowest rounded-xl p-container-padding w-full max-w-md space-y-4">
            <h3 className="font-headline-md text-headline-md text-on-surface">Kopiér tilbud</h3>
            <p className="font-body-md text-body-md text-on-surface-variant">
              Opretter et nyt tilbud med samme linjer, titel og rabat til den valgte kunde.
            </p>
            <form className="space-y-4" onSubmit={handleSubmit}>
              <div>
                <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Kunde</label>
                <select
                  name="customerId"
                  value={customerId}
                  disabled={saving}
                  onChange={(e) => handleCustomerChange(e.target.value)}
                  className="w-full bg-surface-container-lowest border border-outline-variant rounded-lg px-3 py-2 font-body-md text-body-md text-on-surface focus:outline-none focus:border-primary disabled:opacity-50"
                >
                  <option value="">Vælg kunde</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Adresse</label>
                <select
                  name="customerAddressId"
                  value={addressId}
                  disabled={saving || !customerId || addressesPending}
                  onChange={(e) => setAddressId(e.target.value)}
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
              {error && <p className="font-body-md text-body-md text-error">{error}</p>}
              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={saving}
                  onClick={() => {
                    reset();
                    setOpen(false);
                  }}
                >
                  Annuller
                </Button>
                <Button type="submit" disabled={saving}>
                  {saving ? "Kopierer…" : "Kopiér"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
