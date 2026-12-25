"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { updateProjectAction, listCustomerAddressesAction } from "@/app/(owner)/projekter/actions";
import type { Customer, CustomerAddress } from "@/lib/data/customers";

export function EditProjectDialog({
  projectId,
  name,
  address,
  description,
  startDate,
  endDate,
  customers = [],
  customerId: initialCustomerId,
  customerAddressId,
}: {
  projectId: number;
  name: string;
  address: string;
  description: string | null;
  startDate: string | null;
  endDate: string | null;
  customers?: Customer[];
  customerId?: number | null;
  customerAddressId?: number | null;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [customerId, setCustomerId] = useState(initialCustomerId != null ? String(initialCustomerId) : "");
  const [addresses, setAddresses] = useState<CustomerAddress[]>([]);
  const [addressesPending, setAddressesPending] = useState(false);
  const [addressesError, setAddressesError] = useState<string | null>(null);
  // Bumped per load, so a slow response for a since-deselected customer is dropped.
  const latestLoad = useRef(0);
  const { showToast } = useToast();
  const initialCustomerIdString = initialCustomerId != null ? String(initialCustomerId) : "";

  async function loadAddresses(id: string) {
    const load = ++latestLoad.current;
    setAddresses([]);
    setAddressesError(null);
    setAddressesPending(!!id);
    if (!id) return;

    let result: Awaited<ReturnType<typeof listCustomerAddressesAction>>;
    try {
      result = await listCustomerAddressesAction(Number(id));
    } catch {
      result = { error: "Kunne ikke hente adresser" };
    }
    if (load !== latestLoad.current) return;
    setAddresses(result.data ?? []);
    setAddressesError(result.error ?? null);
    setAddressesPending(false);
  }

  function handleOpen() {
    setOpen(true);
    if (initialCustomerId != null) loadAddresses(String(initialCustomerId));
  }

  function handleCancel() {
    setCustomerId(initialCustomerIdString);
    setError(null);
    setOpen(false);
  }

  async function handleCustomerChange(value: string) {
    setCustomerId(value);
    await loadAddresses(value);
  }

  const addressDefaultValue =
    customerId === initialCustomerIdString && customerAddressId != null ? String(customerAddressId) : "";

  return (
    <>
      <Button variant="secondary" onClick={handleOpen}>
        Rediger
      </Button>
      {open && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-surface-container-lowest rounded-xl p-container-padding w-full max-w-md space-y-4">
            <h3 className="font-headline-md text-headline-md text-on-surface">Rediger projekt</h3>
            <form
              className="space-y-4"
              // onSubmit rather than action: React resets an action's form even when it
              // returns an error, which would flip both selects back to "Ingen" - and
              // saving again would then unlink the customer and address.
              onSubmit={async (e) => {
                e.preventDefault();
                const formData = new FormData(e.currentTarget);
                const result = await updateProjectAction(projectId, formData);
                if (result.error) {
                  setError(result.error);
                } else {
                  setError(null);
                  setOpen(false);
                  router.refresh();
                  showToast("Projekt opdateret");
                }
              }}
            >
              <div>
                <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Navn</label>
                <Input name="name" defaultValue={name} required />
              </div>
              <div>
                <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Adresse</label>
                <Input name="address" defaultValue={address} required />
              </div>
              <div>
                <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Beskrivelse</label>
                <textarea
                  name="description"
                  defaultValue={description ?? ""}
                  rows={3}
                  className="w-full bg-surface border border-outline-variant rounded-lg px-3 py-2 font-body-md text-body-md text-on-surface focus:outline-none focus:border-primary"
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Start</label>
                  <Input name="startDate" type="date" defaultValue={startDate ?? ""} />
                </div>
                <div>
                  <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Slut</label>
                  <Input name="endDate" type="date" defaultValue={endDate ?? ""} />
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
                      key={`${customerId}-${addressesPending}`}
                      name="customerAddressId"
                      // Also disabled after a failed load: an enabled select with no
                      // options would submit "Ingen" and clear the saved address.
                      disabled={!customerId || addressesPending || addressesError !== null}
                      defaultValue={addressDefaultValue}
                      className="w-full bg-surface-container-lowest border border-outline-variant rounded-lg px-3 py-2 font-body-md text-body-md text-on-surface focus:outline-none focus:border-primary disabled:opacity-50"
                    >
                      <option value="">Ingen</option>
                      {addresses.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.address}
                        </option>
                      ))}
                    </select>
                    {addressesError && (
                      <p className="font-body-md text-[12px] text-error mt-1">{addressesError}</p>
                    )}
                  </div>
                </div>
              )}
              {error && <p className="font-body-md text-body-md text-error">{error}</p>}
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="secondary" onClick={handleCancel}>
                  Annuller
                </Button>
                <Button type="submit">Gem</Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
