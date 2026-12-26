"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";

export interface AddressListItem {
  id: number;
  label: string | null;
  address: string;
  isBilling: boolean;
  ean: string | null;
  latitude?: number | null;
  longitude?: number | null;
}

export function AddressList({
  customerId,
  addresses,
  onAdd,
  onEdit,
}: {
  customerId: number;
  addresses: AddressListItem[];
  onAdd: (customerId: number, formData: FormData) => Promise<{ error?: string }>;
  onEdit: (customerId: number, addressId: number, formData: FormData) => Promise<{ error?: string }>;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  // The address the dialog is editing, or null when it is adding a new one.
  const [editing, setEditing] = useState<AddressListItem | null>(null);
  const [error, setError] = useState<string | null>(null);

  function openDialog(address: AddressListItem | null) {
    setEditing(address);
    setError(null);
    setOpen(true);
  }

  return (
    <div className="space-y-gutter">
      <div className="flex justify-end">
        <Button onClick={() => openDialog(null)}>Tilføj adresse</Button>
      </div>

      {addresses.length === 0 ? (
        <p className="font-body-md text-body-md text-on-surface-variant">Ingen adresser endnu.</p>
      ) : (
        <div className="space-y-3">
          {addresses.map((address) => (
            <Card key={address.id} className="p-4 hover:shadow-md transition-shadow flex items-center gap-3">
              <Link
                href={`/kunder/${customerId}/adresser/${address.id}`}
                className="flex-1 min-w-0 flex items-center justify-between gap-3"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-title-md text-title-md text-on-surface">{address.address}</span>
                    {address.isBilling && <Badge variant="primary">Faktureringsadresse</Badge>}
                  </div>
                  {address.label && (
                    <p className="font-body-md text-body-md text-on-surface-variant">{address.label}</p>
                  )}
                  {address.ean && (
                    <p className="font-body-md text-[12px] text-on-surface-variant mt-1">EAN {address.ean}</p>
                  )}
                </div>
                <span className="material-symbols-outlined text-on-surface-variant">chevron_right</span>
              </Link>
              <Button type="button" variant="secondary" onClick={() => openDialog(address)}>
                Rediger
              </Button>
            </Card>
          ))}
        </div>
      )}

      {open && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-surface-container-lowest rounded-xl p-container-padding w-full max-w-md space-y-4">
            <h3 className="font-headline-md text-headline-md text-on-surface">
              {editing ? "Rediger adresse" : "Tilføj adresse"}
            </h3>
            <form
              className="space-y-4"
              action={async (formData) => {
                const result = editing
                  ? await onEdit(customerId, editing.id, formData)
                  : await onAdd(customerId, formData);
                if (result.error) {
                  setError(result.error);
                } else {
                  setError(null);
                  setOpen(false);
                  router.refresh();
                }
              }}
            >
              <div>
                <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Adresse</label>
                <Input name="address" defaultValue={editing?.address ?? ""} required />
              </div>
              <div>
                <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Mærkat</label>
                <Input name="label" defaultValue={editing?.label ?? ""} placeholder="f.eks. Lager, Kontor" />
              </div>
              <div>
                <label className="block font-label-md text-label-md text-on-surface-variant mb-1">EAN</label>
                <Input name="ean" defaultValue={editing?.ean ?? ""} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Breddegrad</label>
                  <Input
                    name="latitude"
                    type="number"
                    step="any"
                    defaultValue={editing?.latitude ?? ""}
                  />
                </div>
                <div>
                  <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Længdegrad</label>
                  <Input
                    name="longitude"
                    type="number"
                    step="any"
                    defaultValue={editing?.longitude ?? ""}
                  />
                </div>
              </div>
              <p className="font-body-md text-[12px] text-on-surface-variant">
                Indsæt koordinater fra f.eks. Google Maps for at aktivere GPS-tjek-ind
              </p>
              <label className="flex items-center gap-2 font-body-md text-body-md text-on-surface">
                <input type="checkbox" name="isBilling" defaultChecked={editing?.isBilling ?? false} />
                Faktureringsadresse
              </label>
              {error && <p className="font-body-md text-body-md text-error">{error}</p>}
              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    setError(null);
                    setOpen(false);
                  }}
                >
                  Annuller
                </Button>
                <Button type="submit">{editing ? "Gem" : "Tilføj"}</Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
