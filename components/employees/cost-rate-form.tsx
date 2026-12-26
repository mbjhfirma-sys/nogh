"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { setCostRateAction } from "@/app/(owner)/medarbejdere/actions";

type CurrentRate = { hourlyCostRate: number; overheadPercent: number; effectiveFrom: string } | null;

export function CostRateForm({ employeeId, currentRate }: { employeeId: number; currentRate: CurrentRate }) {
  const [hourlyCostRate, setHourlyCostRate] = useState(currentRate?.hourlyCostRate.toString() ?? "");
  const [overheadPercent, setOverheadPercent] = useState(currentRate?.overheadPercent.toString() ?? "");
  const [effectiveFrom, setEffectiveFrom] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const router = useRouter();
  const { showToast } = useToast();

  function handleSubmit() {
    startTransition(async () => {
      try {
        await setCostRateAction(employeeId, {
          hourlyCostRate: Number(hourlyCostRate),
          overheadPercent: Number(overheadPercent),
          effectiveFrom,
        });
        setError(null);
        showToast("Timepris gemt");
        router.refresh();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Kunne ikke gemme timepris");
      }
    });
  }

  return (
    <div className="space-y-3">
      {currentRate ? (
        <p className="font-body-md text-body-md text-on-surface-variant">
          Nuværende: {currentRate.hourlyCostRate} kr/t + {currentRate.overheadPercent}% overhead (gældende fra {currentRate.effectiveFrom})
        </p>
      ) : (
        <p className="font-body-md text-body-md text-on-surface-variant">Ingen timepris sat endnu.</p>
      )}

      <div>
        <label htmlFor="hourlyCostRate" className="block font-label-md text-label-md text-on-surface-variant mb-1">
          Timepris (kr)
        </label>
        <Input
          id="hourlyCostRate"
          type="number"
          min={0}
          step="0.5"
          value={hourlyCostRate}
          onChange={(e) => setHourlyCostRate(e.target.value)}
        />
      </div>
      <div>
        <label htmlFor="overheadPercent" className="block font-label-md text-label-md text-on-surface-variant mb-1">
          Overhead (%)
        </label>
        <Input
          id="overheadPercent"
          type="number"
          min={0}
          step="0.5"
          value={overheadPercent}
          onChange={(e) => setOverheadPercent(e.target.value)}
        />
      </div>
      <div>
        <label htmlFor="effectiveFrom" className="block font-label-md text-label-md text-on-surface-variant mb-1">
          Gældende fra
        </label>
        <Input id="effectiveFrom" type="date" value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.target.value)} />
      </div>
      {error && <p className="font-body-md text-body-md text-error">{error}</p>}
      <div className="flex justify-end">
        <Button
          type="button"
          disabled={isPending || !hourlyCostRate || !overheadPercent || !effectiveFrom}
          onClick={handleSubmit}
        >
          Gem
        </Button>
      </div>
    </div>
  );
}
