import type { QuoteTotals } from "@/lib/quote-calculations";

const CURRENCY_FORMAT = new Intl.NumberFormat("da-DK", { maximumFractionDigits: 0 });

function formatKr(amount: number): string {
  return `${CURRENCY_FORMAT.format(Math.round(amount))} kr.`;
}

function formatPercent(value: number): string {
  return `${value.toFixed(1).replace(".", ",")}%`;
}

function Stat({ label, value, emphasize }: { label: string; value: string; emphasize?: boolean }) {
  return (
    <div>
      <p className="font-label-md text-[11px] text-on-surface-variant uppercase">{label}</p>
      <p
        className={
          emphasize
            ? "font-title-lg text-title-lg text-on-surface"
            : "font-body-md text-body-md text-on-surface font-semibold"
        }
      >
        {value}
      </p>
    </div>
  );
}

export function QuoteTotalsCard({ totals }: { totals: QuoteTotals }) {
  return (
    <div className="bg-surface-container-lowest border border-surface-variant rounded-xl p-5 space-y-4">
      <h3 className="font-label-md text-label-md text-on-surface-variant uppercase">Totaler</h3>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
        <Stat label="Kostpris" value={formatKr(totals.costTotal)} />
        <Stat label="Salgspris" value={formatKr(totals.sellTotal)} />
        <Stat label="Salgspris efter rabat" value={formatKr(totals.discountedSellTotal)} />
        <Stat label="Dækningsbidrag" value={formatKr(totals.coverageAmount)} />
        <Stat label="Dækningsgrad" value={formatPercent(totals.coveragePercent)} />
        <Stat label="Moms" value={formatKr(totals.vatAmount)} />
      </div>
      <div className="pt-3 border-t border-surface-variant">
        <Stat label="Total inkl. moms" value={formatKr(totals.totalInclVat)} emphasize />
      </div>
    </div>
  );
}
