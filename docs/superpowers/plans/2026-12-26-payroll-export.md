# Payroll Export (Phase J) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the owner pick a date range, see every active carpenter's
approved hours for that range split into normal/overtime per week with
cost computed from their effective-dated cost rate, download it as a
CSV, and mark a period as paid so a later export run never silently
re-includes it as unpaid.

**Architecture:** Two new tables (`payrollExports`,
`payrollExportEntries`); a pure split function
(`computeNormalOvertimeSplit`) mirroring `lib/time-balance.ts`'s
clamped-split shape; `lib/data/payroll.ts` (`getPayrollReport`,
`markPeriodAsPaid`); a CSV serializer; a new "Løneksport" owner page.

**Tech Stack:** Next.js 15 Server Components + Server Actions, Drizzle
ORM, Vitest. No new npm dependency (CSV generation is a handful of lines
of string-joining — this project doesn't use a CSV library anywhere
else; check `package.json` to confirm before adding one).

**Spec:** `docs/superpowers/specs/2026-12-26-payroll-export-design.md`

## Global Constraints

- All new tables carry `organizationId` (denormalized) per `CLAUDE.md`'s
  session-first rule — `payrollExportEntries` inherits scope through
  `payrollExportId`, so it does not need its own column (same shape as
  other join tables in this codebase, e.g. `purchaseOrderLineItems`).
- Everything in `lib/data/payroll.ts` is owner-only via a local,
  duplicated `requireOwner(session)`.
- Only `approved` (`timeEntries.approvalStatus`), `type: "work"` entries
  ever count toward a payroll report — a `pending` entry must never
  appear, and a `break`/other non-work type must never be summed as
  hours worked.
- An archived carpenter (`users.archivedAt` set) is excluded from a new
  report going forward, but an export already containing their
  historical hours is never retroactively changed.
- Overtime is hours-only, never a pay-rate multiplier (see the design
  doc's non-goals) — `computeNormalOvertimeSplit` returns hours, and the
  cost calculation applies the same `hourlyCostRate` to every hour,
  normal or overtime.
- Marking a period paid never deletes, locks, or hides the underlying
  `timeEntries` rows from the existing `/timer` review UI.
- All user-facing copy is Danish. Code, comments, identifiers stay
  English.

## Review Focus

- A range spanning two weeks where one week is light and the other heavy
  must report overtime for the heavy week — summing the whole range
  first and splitting once would wrongly average them into "no
  overtime"; a test must prove each week is judged independently.
- A range's trailing partial week (fewer than 7 days remaining) must
  still use the full `weeklyHoursTarget` as that week's threshold, not a
  pro-rated fraction of it.
- A `pending` (not yet approved) entry inside the requested range must
  never be counted — a test must prove an unapproved entry contributes
  zero hours to the report even though it falls in range.
- Running `getPayrollReport` twice for overlapping ranges after
  `markPeriodAsPaid` was called on the first must surface which entries
  were already paid (via `payrollExportEntries`), without that
  information blocking or altering the second report's own numbers —
  the paid-flag is informational, not exclusionary.
- An archived carpenter must still appear in a report whose range covers
  time they logged before being archived, but must never appear in a
  report whose default range is "going forward" from today if no hours
  exist in range for them (same "nothing to show, don't invent a row"
  behavior as any other filtered list in this codebase).

---

## Task 1: Schema and the report function

**Files:**
- Modify: `db/schema.ts` (add `payrollExports`, `payrollExportEntries`)
- Modify: `db/test-helpers.ts`
- Create: `lib/payroll-split.ts`
- Create: `lib/payroll-split.test.ts`
- Create: `lib/data/payroll.ts`
- Create: `lib/data/payroll.test.ts`

**Interfaces:**
- Produces: `computeNormalOvertimeSplit(totalMinutesByWeek: Map<string,
  number>, weeklyTargetMinutes: number): { weekStart: string;
  normalMinutes: number; overtimeMinutes: number }[]` (pure function —
  `totalMinutesByWeek` keyed by that week's Monday as a
  `copenhagenDateString`; for each entry, `normalMinutes =
  min(total, weeklyTargetMinutes)`, `overtimeMinutes = max(total -
  weeklyTargetMinutes, 0)`); `PayrollReportRow` type (`{ userId: number;
  name: string; weeks: { weekStart: string; normalMinutes: number;
  overtimeMinutes: number }[]; totalNormalMinutes: number;
  totalOvertimeMinutes: number; hourlyCostRate: number;
  overheadPercent: number; totalCost: number; alreadyPaid: boolean }`);
  `getPayrollReport(session, periodStart: string, periodEnd: string):
  Promise<PayrollReportRow[]>` (starts from every `approved`/
  `type: "work"` `timeEntries` row in the org that falls in range —
  never from an iterated list of active users — grouped by `userId`
  then by ISO week via `copenhagenDateString`; this is what makes a
  carpenter with no in-range entries simply absent from the result with
  no special-case code, whether archived or not, and an archived
  carpenter with real in-range entries still appear correctly. Calls
  `computeNormalOvertimeSplit` per person,
  resolves each person's cost rate via a file-local
  `costRateForUserAt(userId, dateString)` — same shape as
  `lib/data/invoices.ts`'s own, duplicated per this project's
  per-file convention, using the *period's start date* as the single
  rate-lookup date for the whole report row, since a payroll report is
  issued once, not per-entry — computes `totalCost`, and sets
  `alreadyPaid: true` only if every one of that person's entries in
  range already has a `payrollExportEntries` row).

- [ ] **Step 1: Write failing tests for `computeNormalOvertimeSplit`**

```typescript
it("splits a single week's total into normal/overtime against the target", () => { ... });
it("judges each week in a multi-week map independently, not summed first", () => {
  // { week1: 50h, week2: 20h } against a 37h target must report week1
  // overtime=13h, week2 overtime=0h - never averaged to 35h/no overtime.
});
it("returns overtimeMinutes 0 and normalMinutes = total when under target", () => { ... });
```

- [ ] **Step 2: Run tests, verify they fail**

- [ ] **Step 3: Implement `computeNormalOvertimeSplit`**

- [ ] **Step 4: Run tests, verify they pass**

- [ ] **Step 5: Write failing tests for schema + `getPayrollReport`**

```typescript
it("excludes a pending (not yet approved) entry from the report", async () => { ... });
it("excludes a break-type entry from the hours sum", async () => { ... });
it("computes totalCost from the person's effective-dated cost rate at the period's start date", async () => { ... });
it("reports a two-week range's heavy week as overtime even though the light week offsets the average", async () => { ... });
it("judges a trailing partial week (e.g. a 3-day stub at the range's end) against the full weeklyHoursTarget, never a pro-rated fraction of it", async () => { ... });
it("marks alreadyPaid true only when every in-range entry has a payrollExportEntries row", async () => { ... });
it("includes an archived carpenter's row when they have approved entries inside the requested range", async () => { ... });
it("omits a carpenter entirely (archived or not) when they have no approved entries inside the requested range, rather than showing a zero-hour row", async () => { ... });
```

- [ ] **Step 6: Run tests, verify they fail**

- [ ] **Step 7: Add schema**

```typescript
export const payrollExports = pgTable("payroll_exports", {
  id: serial("id").primaryKey(),
  organizationId: integer("organization_id").notNull().references(() => organizations.id),
  periodStart: date("period_start").notNull(),
  periodEnd: date("period_end").notNull(),
  exportedAt: timestamp("exported_at").notNull().defaultNow(),
  exportedBy: integer("exported_by").notNull().references(() => users.id),
});

export const payrollExportEntries = pgTable("payroll_export_entries", {
  id: serial("id").primaryKey(),
  payrollExportId: integer("payroll_export_id").notNull().references(() => payrollExports.id, { onDelete: "cascade" }),
  timeEntryId: integer("time_entry_id").notNull().references(() => timeEntries.id, { onDelete: "cascade" }),
});
```

- [ ] **Step 8: Implement `lib/data/payroll.ts`**

- [ ] **Step 9: Run tests, verify they pass**

- [ ] **Step 10: Add the two new tables to `db/test-helpers.ts`**
  (entries before exports, FK direction)

- [ ] **Step 11: `npm run db:generate` + review + `npm run db:migrate`**
  (confirm DB host first)

- [ ] **Step 12: Run full test suite, verify green**

- [ ] **Step 13: Commit**

```bash
git add db/schema.ts db/test-helpers.ts lib/payroll-split.ts lib/payroll-split.test.ts lib/data/payroll.ts lib/data/payroll.test.ts drizzle/
git commit -m "feat: add payroll schema and the normal/overtime report function"
```

---

## Task 2: Mark a period as paid

**Files:**
- Modify: `lib/data/payroll.ts`
- Modify: `lib/data/payroll.test.ts`

**Interfaces:**
- Consumes: `getPayrollReport` (Task 1, same file).
- Produces: `markPeriodAsPaid(session, periodStart: string, periodEnd:
  string): Promise<void>` (creates one `payrollExports` row and, for
  every currently-in-range `approved`/`type: "work"` entry across every
  org carpenter, one `payrollExportEntries` row — via `db.batch`, same
  atomicity convention as `lib/data/quotes.ts`'s own multi-insert
  writes).

- [ ] **Step 1: Write failing tests**

```typescript
it("creates a payrollExports row and one payrollExportEntries row per in-range approved entry", async () => { ... });
it("a later getPayrollReport call for the same range reports alreadyPaid true", async () => { ... });
it("does not affect or delete the underlying timeEntries rows", async () => { ... });
it("rejects a non-owner session", async () => { ... });
```

- [ ] **Step 2: Run tests, verify they fail**

- [ ] **Step 3: Implement `markPeriodAsPaid`**

- [ ] **Step 4: Run tests, verify they pass**

- [ ] **Step 5: Run full test suite, verify green**

- [ ] **Step 6: Commit**

```bash
git add lib/data/payroll.ts lib/data/payroll.test.ts
git commit -m "feat: mark a payroll period as paid"
```

---

## Task 3: CSV export

**Files:**
- Create: `lib/payroll-csv.ts`
- Create: `lib/payroll-csv.test.ts`
- Create: `app/(owner)/loeneksport/[periodStart]/[periodEnd]/csv/route.ts`

**Interfaces:**
- Consumes: `PayrollReportRow`/`getPayrollReport` (Task 1).
- Produces: `buildPayrollCsv(rows: PayrollReportRow[]): string` (header
  row: `Navn;Normaltimer;Overtimer;Timeløn;Overhead %;Samlet pris;Udbetalt`
  — semicolon-delimited, matching this project's Danish-locale CSV
  convention already used for any existing export if one exists, else
  semicolon as the simplest unambiguous choice given kroner amounts
  elsewhere in the UI don't use commas as a thousands separator; hours
  formatted as decimal, e.g. `37.5`, not `HH:MM`, since the report's own
  numbers are already in decimal hours).

- [ ] **Step 1: Write failing tests**

```typescript
it("builds a CSV with a header row and one data row per person", () => { ... });
it("formats hours as decimal, not HH:MM", () => { ... });
it("renders Udbetalt as Ja/Nej from each row's alreadyPaid", () => { ... });
it("returns just the header row for an empty rows array", () => { ... });
```

- [ ] **Step 2: Run tests, verify they fail**

- [ ] **Step 3: Implement `buildPayrollCsv`**

- [ ] **Step 4: Run tests, verify they pass**

- [ ] **Step 5: Implement the download route** (calls `getPayrollReport`
  + `buildPayrollCsv`, responds with
  `Content-Type: text/csv; charset=utf-8` and a
  `Content-Disposition: attachment; filename="loneksport-<periodStart>-<periodEnd>.csv"`
  header)

- [ ] **Step 6: Run full test suite, verify green; `npx tsc --noEmit`
  clean**

- [ ] **Step 7: Commit**

```bash
git add lib/payroll-csv.ts lib/payroll-csv.test.ts "app/(owner)/loeneksport/"
git commit -m "feat: add payroll CSV export download"
```

---

## Task 4: Owner UI

**Files:**
- Create: `app/(owner)/loeneksport/page.tsx`
- Create: `app/(owner)/loeneksport/actions.ts`
- Create: `app/(owner)/loeneksport/actions.test.ts`
- Create: `components/payroll/payroll-report-table.tsx`
- Create: `components/payroll/date-range-picker.tsx` (or reuse an
  existing date-range picker if one already exists elsewhere in this
  codebase — check `components/` for one, e.g. on the hours-comparison
  page, before building a new one)
- Modify: `components/sidebar.tsx` (add the "Løneksport" nav entry)
- Modify: `middleware.ts` (add `/loeneksport` to the owner-prefix list)

**Interfaces:**
- Consumes: everything from Tasks 1-3.

- [ ] **Step 1: Write failing tests for the server action**
  (`markPeriodAsPaidAction(periodStart, periodEnd)` — a thin wrapper
  calling `markPeriodAsPaid` and `revalidatePath("/loeneksport")`)

- [ ] **Step 2: Run tests, verify they fail**

- [ ] **Step 3: Implement the server action**

- [ ] **Step 4: Run tests, verify they pass**

- [ ] **Step 5: Implement `PayrollReportTable`** (one row per person:
  normal/overtime hours, cost, an "Udbetalt" badge when `alreadyPaid`)
  and the `/loeneksport` page wiring it to `getPayrollReport` with a
  date-range picker defaulting to the most recently completed Mon–Sun
  week (Copenhagen time, via `lib/time.ts`), a "Download CSV" link to
  Task 3's route, and a "Markér som udbetalt" button (with a confirming
  note if any shown row is already `alreadyPaid`, per the design doc's
  non-blocking-overlap-warning).

- [ ] **Step 6: Add the sidebar entry and the `middleware.ts`
  owner-prefix entry**

- [ ] **Step 7: Run full test suite, verify green; `npx tsc --noEmit`
  clean**

- [ ] **Step 8: Commit**

```bash
git add "app/(owner)/loeneksport/" components/payroll/ components/sidebar.tsx middleware.ts
git commit -m "feat: add payroll export owner UI"
```
