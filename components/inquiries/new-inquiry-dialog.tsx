"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { createInquiryAction } from "@/app/(owner)/henvendelser/actions";
import type { Customer } from "@/lib/data/customers";

export function NewInquiryDialog({ customers }: { customers: Customer[] }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [contactMode, setContactMode] = useState<"new" | "customer">("new");
  const { showToast } = useToast();

  function reset() {
    setError(null);
    setContactMode("new");
  }

  return (
    <>
      <Button onClick={() => setOpen(true)}>Ny henvendelse</Button>
      {open && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-surface-container-lowest rounded-xl p-container-padding w-full max-w-md space-y-4">
            <h3 className="font-headline-md text-headline-md text-on-surface">Ny henvendelse</h3>
            <form
              className="space-y-4"
              action={async (formData) => {
                const result = await createInquiryAction(formData);
                if (result.error) {
                  setError(result.error);
                } else {
                  reset();
                  setOpen(false);
                  showToast("Henvendelse oprettet");
                }
              }}
            >
              <div>
                <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Emne</label>
                <Input name="subject" required />
              </div>
              <div>
                <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Beskrivelse</label>
                <textarea
                  name="description"
                  rows={3}
                  className="w-full bg-surface-container-lowest border border-outline-variant rounded-lg px-3 py-2 font-body-md text-body-md text-on-surface focus:outline-none focus:border-primary"
                />
              </div>
              <div>
                <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Opfølgningsdato</label>
                <Input name="followUpAt" type="date" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Prioritet</label>
                  <select
                    name="priority"
                    defaultValue=""
                    className="w-full bg-surface-container-lowest border border-outline-variant rounded-lg px-3 py-2 font-body-md text-body-md text-on-surface focus:outline-none focus:border-primary"
                  >
                    <option value="">Ikke angivet</option>
                    <option value="low">Lav</option>
                    <option value="medium">Mellem</option>
                    <option value="high">Høj</option>
                  </select>
                </div>
                <div>
                  <label className="block font-label-md text-label-md text-on-surface-variant mb-1">
                    Sandsynlighed (%)
                  </label>
                  <Input name="winProbabilityPercent" type="number" min={0} max={100} />
                </div>
                <div>
                  <label className="block font-label-md text-label-md text-on-surface-variant mb-1">
                    Forventet værdi (kr.)
                  </label>
                  <Input name="expectedValueDkk" type="number" min={0} />
                </div>
                <div>
                  <label className="block font-label-md text-label-md text-on-surface-variant mb-1">
                    Forventet lukning
                  </label>
                  <Input name="expectedCloseDate" type="date" />
                </div>
              </div>
              <div>
                <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Kontakt</label>
                <div className="flex gap-4 mb-2">
                  <label className="flex items-center gap-2 font-body-md text-body-md text-on-surface">
                    <input
                      type="radio"
                      name="contactMode"
                      value="new"
                      checked={contactMode === "new"}
                      onChange={() => setContactMode("new")}
                    />
                    Ny kontakt
                  </label>
                  <label className="flex items-center gap-2 font-body-md text-body-md text-on-surface">
                    <input
                      type="radio"
                      name="contactMode"
                      value="customer"
                      checked={contactMode === "customer"}
                      onChange={() => setContactMode("customer")}
                    />
                    Eksisterende kunde
                  </label>
                </div>
                {contactMode === "customer" ? (
                  <select
                    name="customerId"
                    required
                    defaultValue=""
                    className="w-full bg-surface-container-lowest border border-outline-variant rounded-lg px-3 py-2 font-body-md text-body-md text-on-surface focus:outline-none focus:border-primary"
                  >
                    <option value="" disabled>
                      Vælg kunde…
                    </option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="space-y-3">
                    <Input name="contactName" placeholder="Navn" />
                    <Input name="contactEmail" type="email" placeholder="E-mail" autoCapitalize="none" autoCorrect="off" />
                    <Input name="contactPhone" type="tel" placeholder="Telefon" />
                  </div>
                )}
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
