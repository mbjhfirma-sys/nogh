"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { updateBillingRatesAction } from "@/app/(owner)/indstillinger/actions";

export function BillingRatesForm({
  defaultHourlyBillingRate,
  defaultMaterialMarkupPercent,
}: {
  defaultHourlyBillingRate: number | null;
  defaultMaterialMarkupPercent: number | null;
}) {
  const [error, setError] = useState<string | null>(null);
  const { showToast } = useToast();

  return (
    <form
      className="space-y-4"
      action={async (formData) => {
        const result = await updateBillingRatesAction(formData);
        if (result.error) {
          setError(result.error);
        } else {
          setError(null);
          showToast("Faktureringsrater opdateret");
        }
      }}
    >
      <div>
        <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Timepris til kunder (kr)</label>
        <Input
          name="defaultHourlyBillingRate"
          type="number"
          min={0}
          step="1"
          required
          defaultValue={defaultHourlyBillingRate ?? undefined}
        />
      </div>
      <div>
        <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Materialeavance (%)</label>
        <Input
          name="defaultMaterialMarkupPercent"
          type="number"
          min={0}
          step="1"
          required
          defaultValue={defaultMaterialMarkupPercent ?? undefined}
        />
      </div>
      <p className="font-label-md text-label-md text-on-surface-variant mt-2">
        Bruges når en faktura oprettes direkte fra et projekt (uden et forudgående tilbud) - timer faktureres til
        timeprisen her, og materialer til deres kendte indkøbspris plus avancen. Skal være udfyldt, før en faktura kan
        oprettes på denne måde.
      </p>
      {error && <p className="font-body-md text-body-md text-error">{error}</p>}
      <div className="flex justify-end pt-2">
        <Button type="submit">Gem</Button>
      </div>
    </form>
  );
}
