"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { updateCustomerAction } from "@/app/(owner)/kunder/actions";

export function EditCustomerDialog({
  customerId,
  type,
  name,
  cvr,
  email,
  phone,
  discountPercent,
  discountNote,
  paymentTermsDays,
}: {
  customerId: number;
  type: "private" | "business";
  name: string;
  cvr: string | null;
  email: string | null;
  phone: string | null;
  discountPercent: number | null;
  discountNote: string | null;
  paymentTermsDays: number | null;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { showToast } = useToast();

  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        Rediger
      </Button>
      {open && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-surface-container-lowest rounded-xl p-container-padding w-full max-w-md space-y-4">
            <h3 className="font-headline-md text-headline-md text-on-surface">Rediger kunde</h3>
            <form
              className="space-y-4"
              action={async (formData) => {
                const result = await updateCustomerAction(customerId, formData);
                if (result.error) {
                  setError(result.error);
                } else {
                  setError(null);
                  setOpen(false);
                  router.refresh();
                  showToast("Kunde opdateret");
                }
              }}
            >
              <div>
                <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Type</label>
                <div className="flex gap-4">
                  <label className="flex items-center gap-2 font-body-md text-body-md text-on-surface">
                    <input type="radio" name="type" value="private" defaultChecked={type === "private"} />
                    Privat
                  </label>
                  <label className="flex items-center gap-2 font-body-md text-body-md text-on-surface">
                    <input type="radio" name="type" value="business" defaultChecked={type === "business"} />
                    Erhverv
                  </label>
                </div>
              </div>
              <div>
                <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Navn</label>
                <Input name="name" defaultValue={name} required />
              </div>
              <div>
                <label className="block font-label-md text-label-md text-on-surface-variant mb-1">CVR</label>
                <Input name="cvr" defaultValue={cvr ?? ""} maxLength={8} />
              </div>
              <div>
                <label className="block font-label-md text-label-md text-on-surface-variant mb-1">E-mail</label>
                <Input name="email" type="email" defaultValue={email ?? ""} autoCapitalize="none" autoCorrect="off" />
              </div>
              <div>
                <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Telefon</label>
                <Input name="phone" type="tel" defaultValue={phone ?? ""} />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Rabat %</label>
                  <Input
                    name="discountPercent"
                    type="number"
                    min={0}
                    max={100}
                    step="0.1"
                    defaultValue={discountPercent ?? ""}
                  />
                </div>
                <div>
                  <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Rabatnote</label>
                  <Input name="discountNote" defaultValue={discountNote ?? ""} />
                </div>
              </div>
              <div>
                <label className="block font-label-md text-label-md text-on-surface-variant mb-1">
                  Betalingsbetingelser (dage)
                </label>
                <Input
                  name="paymentTermsDays"
                  type="number"
                  min={1}
                  step="1"
                  defaultValue={paymentTermsDays ?? ""}
                />
              </div>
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
                <Button type="submit">Gem</Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
