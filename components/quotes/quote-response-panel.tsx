import Link from "next/link";
import { formatCopenhagenDayLabel, formatCopenhagenTime } from "@/lib/time";
import type { Quote } from "@/lib/data/quotes";

/** The customer's answer to a quote, for the owner. Renders nothing until there is one. */
export function QuoteResponsePanel({
  quote,
}: {
  quote: Pick<Quote, "status" | "respondedByName" | "respondedAt" | "rejectionReason" | "projectId">;
}) {
  if (quote.status !== "accepted" && quote.status !== "rejected") return null;
  const accepted = quote.status === "accepted";

  return (
    <div className="bg-surface-container-lowest border border-surface-variant rounded-xl p-5 space-y-4">
      <h3 className="font-label-md text-label-md text-on-surface-variant uppercase">Kundens svar</h3>
      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label={accepted ? "Accepteret af" : "Afvist af"} value={quote.respondedByName ?? "Ikke oplyst"} />
        <Field
          label="Tidspunkt"
          value={
            quote.respondedAt
              ? `${formatCopenhagenDayLabel(quote.respondedAt)} kl. ${formatCopenhagenTime(quote.respondedAt)}`
              : "Ikke oplyst"
          }
        />
        {!accepted && <Field label="Begrundelse" value={quote.rejectionReason ?? "Ingen begrundelse angivet"} />}
      </dl>

      {accepted && quote.projectId != null && (
        <Link
          href={`/projekter/${quote.projectId}`}
          className="inline-flex items-center gap-1 font-label-md text-label-md text-primary hover:underline"
        >
          Gå til projektet
          <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
            arrow_forward
          </span>
        </Link>
      )}

      {/* Accepting commits before the project is created (see
          acceptQuoteByToken), so a failure there leaves an accepted quote
          with no project - this is where the owner finds out. Deleting the
          project later leaves the same state, hence the either/or wording. */}
      {accepted && quote.projectId == null && (
        <div
          role="alert"
          className="flex gap-3 rounded-lg border border-error bg-error-container px-4 py-3 text-on-error-container"
        >
          <span className="material-symbols-outlined" aria-hidden="true">
            warning
          </span>
          <div>
            <p className="font-body-md text-body-md font-semibold">Der er ikke knyttet et projekt til tilbuddet</p>
            <p className="font-body-md text-body-md">
              Kunden har accepteret, men projektet blev enten ikke oprettet, eller også er det slettet siden. Opret det
              manuelt under Projekter, hvis det mangler.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="font-label-md text-[11px] text-on-surface-variant uppercase">{label}</dt>
      <dd className="font-body-md text-body-md text-on-surface whitespace-pre-line">{value}</dd>
    </div>
  );
}
