# Payroll Export — Design

**Phase J of the platform feature roadmap**
(`docs/superpowers/specs/2026-12-26-platform-feature-roadmap-design.md`)
**Depends on:** Phase A's `userCostRates` (`hourlyCostRate` +
`overheadPercent`, effective-dated) — merged into `main`.

## Current state (confirmed by reading the live code) — more exists than the roadmap implies

Reading `db/schema.ts`/`lib/data/time-entries.ts` shows this phase is
**not starting from zero**, unlike the roadmap's framing as a new build:

- `timeEntries.approvalStatus` (`pending`/`approved`) already exists, and
  `approveTimeEntries(session, entryIds)` is already wired into
  `/timer`'s owner UI (`app/(owner)/timer/actions.ts`'s
  `approveTimeEntriesAction`). "Pay-period-scoped hour approval" is
  already a real, working feature — just not yet scoped to a pay period
  or connected to an export.
- `userCostRates` (Phase A) already gives exactly the effective-dated
  `hourlyCostRate`/`overheadPercent` per person this phase needs.
- `organizations.weeklyHoursTarget` (default 37, "the real work week")
  already exists as the org's own definition of a normal week, currently
  used by the Project/Etape/Blok time-target engine
  (`lib/time-balance.ts`) — a different, project-scoped concept
  (budget-vs-used on one project), but the same number is the natural,
  already-configured threshold for "normal vs. overtime" on a *person's*
  week, so this phase reuses the column rather than adding a new setting.

What's genuinely missing, matching the roadmap's real gap: a pay-period
concept, a normal/overtime split *per person per week* (as opposed to
per-project), and an actual export. This keeps the roadmap's own framing
of this phase as "small" - because most of its load-bearing pieces
already exist.

## Goals

- A payroll export page: pick a date range (defaulting to the most
  recently completed Mon–Sun week, Copenhagen time), see every active
  carpenter's **approved** hours in that range split into normal vs.
  overtime per week (a range spanning more than one week splits
  week-by-week, each week judged against `weeklyHoursTarget`
  independently — never summed across the whole range first, so a
  light week and a heavy week in the same export don't average out into
  a false "no overtime" result).
- Each person's row shows normal hours, overtime hours, their effective
  `hourlyCostRate`/`overheadPercent` for that period (from
  `userCostRates`, date-resolved per entry exactly like
  `lib/data/invoices.ts`'s `costRateForUserAt` — same pattern, reused by
  name/shape, not imported, per this project's per-file-duplication
  convention), and a total cost (`(normalHours + overtimeHours) *
  hourlyCostRate * (1 + overheadPercent / 100)` — overtime pay-rate
  premiums are explicitly out of scope, see Non-goals).
- A CSV download of that same data — this is the actual "export" a
  bookkeeper/payroll bureau consumes, per the roadmap's own framing that
  Simpledesk (like Byggers) never runs payroll itself.
- An **"Markér som udbetalt"** action per exported period that flags
  every included entry so re-running the same export later clearly shows
  which periods were already paid (never silently re-included,
  preventing an accidental double-pay confusion) — without blocking a
  correction: a paid entry can still be viewed, just not silently
  re-exported as if unpaid.

## Non-goals / anti-goals

- No overtime pay-rate premium (e.g. "overtime pays 1.5×"). This phase
  reports overtime *hours*, not overtime *pay* — the bookkeeper/payroll
  bureau applies whatever rate structure their own payroll rules dictate
  that is outside this product's scope (matching the roadmap's own
  framing that Byggers itself doesn't run payroll either).
- No new approval UI — `approveTimeEntries`/`/timer`'s existing review
  flow is unchanged and is this phase's only approval step. This phase
  only adds the period/export/paid-marking layer on top of it.
- No integration with any actual payroll provider/bureau API. The CSV is
  the deliverable; what the owner does with it (email it, upload it to a
  bureau's own portal) is out of scope, same as the roadmap's own framing.
- No per-person custom overtime threshold. `weeklyHoursTarget` is
  org-wide today (no per-person override exists anywhere in the schema)
  and this phase doesn't add one — YAGNI until a real multi-rate
  business shows the org-wide number is wrong for someone.
- Marking a period as paid never deletes or locks the underlying
  `timeEntries` rows — it's a separate marker, not a status that removes
  the owner's ability to still view or (via the existing Timer UI)
  correct a mistake later.

## Data model

- `payrollExports`: `id`, `organizationId`, `periodStart` (date),
  `periodEnd` (date), `exportedAt` (timestamp, default now), `exportedBy`
  (FK to users).
- `payrollExportEntries`: `id`, `payrollExportId` (FK, cascade delete),
  `timeEntryId` (FK to `timeEntries`, `onDelete: "cascade"` — if the
  underlying entry is ever deleted, its having-been-paid record should
  disappear with it, not dangle) — this join table is what
  "Markér som udbetalt" writes to, and is what a later export run checks
  against to warn (not block) on overlap.

## Normal/overtime split algorithm

For each person, for each `weeklyHoursTarget`-defined week (Mon–Sun,
Copenhagen) that overlaps the requested range, sum that person's
`approved`, `type: "work"` time entries' durations falling within that
week (clipped to the requested range's boundary where a week only
partially overlaps it — a 3-day partial week at the range's edge is
judged against the same full `weeklyHoursTarget`, since a carpenter who
works 40 hours in a 3-day stub week at the end of a range is still over
target for real, not entitled to a pro-rated threshold). `normalHours =
min(totalHours, weeklyHoursTarget)`, `overtimeHours = max(totalHours -
weeklyHoursTarget, 0)` — same clamped-at-zero shape `lib/time-balance.ts`
already establishes as this project's convention for this kind of
split, reimplemented here for a person-across-projects sum rather than a
project-scoped one.

## Authorization

Owner-only throughout (`requireOwner(session)`, duplicated locally).

## UI

A new "Løneksport" owner page: a date-range picker (defaulting to last
full week), a table (one row per active carpenter: normal/overtime
hours, cost, a "Udbetalt" badge if already marked), a "Download CSV"
button, and a "Markér som udbetalt" action over the currently-shown
period — with a confirming note if any of its entries were already
included in an earlier export (never blocking, per Non-goals, just
surfacing the fact).

## Reused patterns

- Effective-dated cost rate resolution: same shape as
  `lib/data/invoices.ts`'s `costRateForUserAt`, duplicated per
  convention.
- Normal/overtime clamped split: same shape as
  `lib/time-balance.ts`'s `computeTimeBalance`, reimplemented for a
  person-level weekly sum rather than a project-level budget.
- Owner-only CRUD: this codebase's established local
  `requireOwner(session)` convention.
