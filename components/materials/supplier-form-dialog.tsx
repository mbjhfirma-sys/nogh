"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { createSupplierAction, updateSupplierAction } from "@/app/(owner)/materialer/actions";

interface Supplier {
  id: number;
  name: string;
  contactEmail: string | null;
  contactPhone: string | null;
  discountPercent: number;
  notes: string | null;
}

export function SupplierFormDialog({ supplier, onClose }: { supplier?: Supplier; onClose: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const router = useRouter();
  const { showToast } = useToast();
  const isEdit = !!supplier;

  async function handleSubmit(formData: FormData) {
    setPending(true);
    setError(null);
    try {
      const result = isEdit ? await updateSupplierAction(supplier!.id, formData) : await createSupplierAction(formData);
      if (result.error) {
        setError(result.error);
        return;
      }
      showToast(isEdit ? "Leverandør opdateret" : "Leverandør oprettet");
      router.refresh();
      onClose();
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
      <div className="bg-surface-container-lowest rounded-xl p-container-padding w-full max-w-md space-y-4">
        <h3 className="font-headline-md text-headline-md text-on-surface">
          {isEdit ? "Rediger leverandør" : "Ny leverandør"}
        </h3>
        <form className="space-y-4" action={handleSubmit}>
          <div>
            <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Navn</label>
            <Input name="name" required defaultValue={supplier?.name} />
          </div>
          <div>
            <label className="block font-label-md text-label-md text-on-surface-variant mb-1">E-mail</label>
            <Input name="contactEmail" type="email" defaultValue={supplier?.contactEmail ?? ""} />
          </div>
          <div>
            <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Telefon</label>
            <Input name="contactPhone" type="tel" defaultValue={supplier?.contactPhone ?? ""} />
          </div>
          <div>
            <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Rabat %</label>
            <Input
              name="discountPercent"
              type="number"
              min={0}
              max={100}
              step="0.1"
              defaultValue={supplier?.discountPercent ?? 0}
            />
          </div>
          <div>
            <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Noter</label>
            <Input name="notes" defaultValue={supplier?.notes ?? ""} />
          </div>
          {error && <p className="font-body-md text-body-md text-error">{error}</p>}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={onClose} disabled={pending}>
              Annuller
            </Button>
            <Button type="submit" disabled={pending}>
              {isEdit ? "Gem" : "Opret"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
