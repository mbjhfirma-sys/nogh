"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { GenerateInvoiceDialog, type QuotePickerOption, type ProjectPickerOption } from "./generate-invoice-dialog";
import type { Invoice } from "@/lib/data/invoices";

export type InvoiceListRow = {
  invoice: Pick<Invoice, "id" | "invoiceNumber" | "status" | "dueAt" | "issuedAt">;
  customerName: string;
  totalInclVat: number;
  daysOverdue: number | null;
};

export type ReminderDueRow = { id: number; invoiceNumber: string; customerName: string };

type InvoiceStatus = Invoice["status"];

const STATUS_LABELS: Record<InvoiceStatus, string> = {
  draft: "Kladde",
  sent: "Sendt",
  paid: "Betalt",
  overdue: "Forfalden",
  void: "Annulleret",
};

const STATUS_VARIANT: Record<InvoiceStatus, "neutral" | "primary" | "success" | "error"> = {
  draft: "neutral",
  sent: "primary",
  paid: "success",
  overdue: "error",
  void: "neutral",
};

export function InvoiceStatusBadge({ status }: { status: InvoiceStatus }) {
  return <Badge variant={STATUS_VARIANT[status]}>{STATUS_LABELS[status]}</Badge>;
}

const CURRENCY_FORMAT = new Intl.NumberFormat("da-DK", { maximumFractionDigits: 0 });

function formatKr(amount: number): string {
  return `${CURRENCY_FORMAT.format(amount)} kr.`;
}

function formatDate(dateString: string | null): string {
  if (!dateString) return "—";
  return new Intl.DateTimeFormat("da-DK", { dateStyle: "medium", timeZone: "Europe/Copenhagen" }).format(
    new Date(`${dateString}T00:00:00`)
  );
}

type Filter = "all" | "outstanding" | "overdue" | "paid";

const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "Alle" },
  { key: "outstanding", label: "Udestående" },
  { key: "overdue", label: "Forfaldne" },
  { key: "paid", label: "Betalt" },
];

function matchesFilter(row: InvoiceListRow, filter: Filter): boolean {
  if (filter === "all") return true;
  if (filter === "paid") return row.invoice.status === "paid";
  if (filter === "overdue") return row.daysOverdue !== null;
  // outstanding: sent/overdue status, not yet actually past its due date.
  return (row.invoice.status === "sent" || row.invoice.status === "overdue") && row.daysOverdue === null;
}

function ReminderBanner({ remindersDue }: { remindersDue: ReminderDueRow[] }) {
  if (remindersDue.length === 0) return null;

  return (
    <div className="bg-error-container/40 border border-error/30 rounded-xl p-3">
      <div className="flex items-center gap-2 mb-2">
        <span className="material-symbols-outlined text-error text-[18px]">warning</span>
        <h4 className="font-label-md text-label-md text-error font-bold">Fakturaer klar til påmindelse</h4>
      </div>
      <ul className="space-y-1">
        {remindersDue.map((r) => (
          <li key={r.id}>
            <Link href={`/fakturaer/${r.id}`} className="font-body-md text-body-md text-on-surface hover:underline">
              {r.invoiceNumber} · {r.customerName}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function InvoiceList({
  rows,
  remindersDue,
  availableQuotes,
  availableProjects,
}: {
  rows: InvoiceListRow[];
  remindersDue: ReminderDueRow[];
  availableQuotes: QuotePickerOption[];
  availableProjects: ProjectPickerOption[];
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const filtered = useMemo(() => rows.filter((row) => matchesFilter(row, filter)), [rows, filter]);

  return (
    <div className="space-y-gutter">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-headline-lg text-headline-lg text-on-surface">Fakturaer</h2>
          <p className="font-body-md text-body-md text-on-surface-variant mt-1">{rows.length} fakturaer</p>
        </div>
        <GenerateInvoiceDialog availableQuotes={availableQuotes} availableProjects={availableProjects} />
      </div>

      <ReminderBanner remindersDue={remindersDue} />

      <div className="flex gap-2 flex-wrap">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            onClick={() => setFilter(f.key)}
            className={
              filter === f.key
                ? "px-3.5 py-1.5 rounded-full bg-on-surface text-surface font-label-md text-label-md font-semibold"
                : "px-3.5 py-1.5 rounded-full border border-outline-variant text-on-surface-variant font-label-md text-label-md font-semibold"
            }
          >
            {f.label}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <p className="font-body-md text-body-md text-on-surface-variant">Ingen fakturaer fundet.</p>
      ) : (
        <div className="bg-surface-container-lowest border border-surface-variant rounded-2xl overflow-x-auto">
          <table className="w-full border-collapse min-w-[720px]">
            <thead>
              <tr className="bg-surface-container-low border-b border-surface-variant">
                <th className="text-left p-2.5 pl-4 font-label-md text-label-md text-on-surface-variant font-bold tracking-wide">
                  FAKTURA
                </th>
                <th className="text-left p-2.5 font-label-md text-label-md text-on-surface-variant font-bold tracking-wide">
                  KUNDE
                </th>
                <th className="text-left p-2.5 font-label-md text-label-md text-on-surface-variant font-bold tracking-wide">
                  STATUS
                </th>
                <th className="text-left p-2.5 font-label-md text-label-md text-on-surface-variant font-bold tracking-wide">
                  BELØB (INKL. MOMS)
                </th>
                <th className="text-left p-2.5 font-label-md text-label-md text-on-surface-variant font-bold tracking-wide">
                  FORFALDSDATO
                </th>
                <th className="text-left p-2.5 pr-4 font-label-md text-label-md text-on-surface-variant font-bold tracking-wide">
                  DAGE FORFALDEN
                </th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(({ invoice, customerName, totalInclVat, daysOverdue }) => (
                <tr
                  key={invoice.id}
                  className={`border-b border-surface-variant last:border-b-0 ${
                    daysOverdue !== null ? "border-error/60 bg-error-container/20" : ""
                  }`}
                >
                  <td className="p-0">
                    <Link
                      href={`/fakturaer/${invoice.id}`}
                      className="flex flex-col gap-0.5 p-2.5 pl-4 hover:bg-surface-container transition-colors"
                    >
                      <span className="font-body-md text-body-md text-on-surface font-semibold">
                        {invoice.invoiceNumber}
                      </span>
                    </Link>
                  </td>
                  <td className="p-2.5 font-body-md text-body-md text-on-surface-variant">{customerName}</td>
                  <td className="p-2.5">
                    <InvoiceStatusBadge status={invoice.status} />
                  </td>
                  <td className="p-2.5 font-body-md text-body-md text-on-surface-variant">{formatKr(totalInclVat)}</td>
                  <td className="p-2.5 font-body-md text-body-md text-on-surface-variant">{formatDate(invoice.dueAt)}</td>
                  <td className="p-2.5 pr-4 font-body-md text-body-md text-on-surface-variant">
                    {daysOverdue !== null ? (
                      <Badge variant="error">{daysOverdue} dage</Badge>
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
