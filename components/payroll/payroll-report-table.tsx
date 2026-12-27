"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useToast } from "@/components/ui/toast";
import { markPeriodAsPaidAction } from "@/app/(owner)/loeneksport/actions";
import type { PayrollReportRow } from "@/lib/data/payroll";

const KR_FORMAT = new Intl.NumberFormat("da-DK", { maximumFractionDigits: 0 });

function formatHours(minutes: number): string {
  return (minutes / 60).toFixed(1).replace(".", ",");
}

function formatKr(amount: number): string {
  return `${KR_FORMAT.format(Math.round(amount))} kr.`;
}

export function PayrollReportTable({
  rows,
  periodStart,
  periodEnd,
}: {
  rows: PayrollReportRow[];
  periodStart: string;
  periodEnd: string;
}) {
  const { showToast } = useToast();
  const [confirming, setConfirming] = useState(false);
  const [marking, setMarking] = useState(false);

  const alreadyPaidCount = rows.filter((row) => row.alreadyPaid).length;

  async function handleMarkAsPaid() {
    setMarking(true);
    try {
      await markPeriodAsPaidAction(periodStart, periodEnd);
      setConfirming(false);
      showToast("Perioden er markeret som udbetalt");
    } catch (err) {
      showToast(err instanceof Error && err.message ? err.message : "Kunne ikke markere perioden som udbetalt", "error");
    } finally {
      setMarking(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-end gap-2">
        <a
          href={`/loeneksport/${periodStart}/${periodEnd}/csv`}
          className="px-4 py-2 border border-outline-variant rounded-lg text-on-surface-variant font-body-md text-body-md hover:bg-surface-container-low transition-colors"
        >
          Download CSV
        </a>
        <Button type="button" variant="primary" onClick={() => setConfirming(true)}>
          Markér som udbetalt
        </Button>
      </div>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-surface-container-low border-b border-surface-container-high">
                <th className="p-4 font-label-md text-label-md text-on-surface-variant uppercase tracking-wider">
                  Medarbejder
                </th>
                <th className="p-4 font-label-md text-label-md text-on-surface-variant uppercase tracking-wider text-right">
                  Normaltimer
                </th>
                <th className="p-4 font-label-md text-label-md text-on-surface-variant uppercase tracking-wider text-right">
                  Overtimer
                </th>
                <th className="p-4 font-label-md text-label-md text-on-surface-variant uppercase tracking-wider text-right">
                  Pris
                </th>
                <th className="p-4 font-label-md text-label-md text-on-surface-variant uppercase tracking-wider">Status</th>
              </tr>
            </thead>
            <tbody className="font-body-md text-body-md text-on-surface">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-on-surface-variant">
                    Ingen godkendte registreringer i den valgte periode.
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr
                    key={row.userId}
                    className="border-b border-surface-container-high hover:bg-surface-bright transition-colors"
                  >
                    <td className="p-4">{row.name}</td>
                    <td className="p-4 text-right">{formatHours(row.totalNormalMinutes)}</td>
                    <td className="p-4 text-right">{formatHours(row.totalOvertimeMinutes)}</td>
                    <td className="p-4 text-right font-medium">{formatKr(row.totalCost)}</td>
                    <td className="p-4">
                      {row.alreadyPaid ? (
                        <Badge variant="success">Udbetalt</Badge>
                      ) : (
                        <Badge variant="neutral">Ikke udbetalt</Badge>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {confirming && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <Card className="p-container-padding w-full max-w-md space-y-4">
            <h3 className="font-headline-md text-headline-md text-on-surface">Markér periode som udbetalt?</h3>
            <p className="font-body-md text-body-md text-on-surface-variant">
              Dette markerer alle godkendte registreringer i perioden {periodStart} til {periodEnd} som udbetalt.
            </p>
            {alreadyPaidCount > 0 && (
              <p className="font-body-md text-body-md text-on-surface-variant">
                Bemærk: {alreadyPaidCount} af {rows.length} viste medarbejdere er allerede markeret som udbetalt for en
                overlappende periode.
              </p>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => setConfirming(false)} disabled={marking}>
                Annuller
              </Button>
              <Button type="button" variant="primary" onClick={handleMarkAsPaid} disabled={marking}>
                {marking ? "Markerer..." : "Markér som udbetalt"}
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
