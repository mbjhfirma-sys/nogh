import { formatCopenhagenDayLabel, formatCopenhagenTime } from "@/lib/time";

/** How many times, and when the customer last opened, a sent quote's public
 *  link. Renders nothing until the first view - a sent-but-unopened quote
 *  shows no badge at all, distinct from "0 gange", which would read as a
 *  claim rather than an absence of data. */
export function QuoteViewCountBadge({
  viewCount,
  lastViewedAt,
}: {
  viewCount: number;
  lastViewedAt: Date | null;
}) {
  if (viewCount === 0) return null;

  const timesLabel = viewCount === 1 ? "1 gang" : `${viewCount} gange`;
  const lastViewedLabel = lastViewedAt
    ? `, senest ${formatCopenhagenDayLabel(lastViewedAt)} kl. ${formatCopenhagenTime(lastViewedAt)}`
    : "";

  return (
    <p className="font-label-md text-label-md text-on-surface-variant">
      Set {timesLabel}
      {lastViewedLabel}
    </p>
  );
}
