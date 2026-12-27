import { requireOwnerSession } from "@/lib/data/session";
import { getPayrollReport } from "@/lib/data/payroll";
import { addDays, addWeeks, getMondayOf } from "@/lib/calendar-week";
import { DateRangePicker } from "@/components/payroll/date-range-picker";
import { PayrollReportTable } from "@/components/payroll/payroll-report-table";

export default async function PayrollExportPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const { from, to } = await searchParams;
  const session = await requireOwnerSession();

  const thisMonday = getMondayOf(new Date());
  const defaultFrom = addWeeks(thisMonday, -1);
  const defaultTo = addDays(defaultFrom, 6);
  const periodStart = from ?? defaultFrom;
  const periodEnd = to ?? defaultTo;

  const rows = await getPayrollReport(session, periodStart, periodEnd);

  return (
    <div className="space-y-gutter">
      <div>
        <h1 className="font-headline-lg text-headline-lg text-on-surface">Løneksport</h1>
        <p className="font-body-md text-body-md text-on-surface-variant">
          Se godkendte timer og lønomkostning for en periode, fordelt på normaltimer og overtimer per uge, og markér
          perioden som udbetalt når lønnen er kørt.
        </p>
      </div>

      <DateRangePicker key={`${periodStart}-${periodEnd}`} basePath="/loeneksport" from={periodStart} to={periodEnd} />

      <PayrollReportTable rows={rows} periodStart={periodStart} periodEnd={periodEnd} />
    </div>
  );
}
