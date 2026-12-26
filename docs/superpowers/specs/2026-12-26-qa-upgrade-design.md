# QA / Photo Tab Upgrade — Design

## Intent and why

Phase E of the platform roadmap
(`docs/superpowers/specs/2026-12-26-platform-feature-roadmap-design.md`).
Confirmed by reading the live code before writing this doc: unlike
Phases C and D, this one genuinely has none of its target features yet
— `project_photos` (`db/schema.ts:376-393`) has only `blobUrl`/`note`
and optional task/extra-work tagging; `lib/data/photos.ts` only
supports create+list, no update (so there is no way to tag an existing
photo's QA status after upload); there is no checklist concept anywhere
(`tasks` is a generic project-task list with no link to a quote or to
photos). This is a real net-new subsystem layered onto an existing tab,
sized similarly to Phase B/C.

**Reused precedent, not invented fresh**: this phase borrows two
patterns this codebase already has working, rather than designing new
ones — quotes' versioning + session-less token-based customer response
(`quotes.accessToken`/`sentAt`/`respondedAt`/`respondedByName`/
`respondedByIp`, `app/tilbud-svar/[token]`) for the QA report's own
send/sign flow, and (once it merges) Phase B's `lib/ai/quote-draft.ts`
AI-drafting conventions (lazy client construction, a configured-check
function, zod-validated structured output, never-fabricate-with-no-
grounding) for AI-generated checklists.

## Goals

1. AI-generated checklist derived from the project's originating
   quote's line items.
2. Tri-state photo tagging: OK / deviation / not relevant.
3. Missing-photo enforcement: a checklist item with no linked photo is
   visibly flagged.
4. Before/after pairing: a deviation photo can be linked to a later
   "repaired" photo documenting the fix.
5. Version-locking: once a QA report is sent to the customer, its
   checklist and photo tags are frozen; a new issue found afterward
   starts a new version, never silently mutates a sent one.
6. Customer e-signature on the sent report, session-less and token-
   based like a quote's accept/reject.
7. A stale-QA red flag on the project list for an active project with
   no QA checklist, or a sent-but-unsigned one, past a threshold.

## Non-goals

- Replacing or merging with the existing `tasks` system — a QA
  checklist item is its own thing, not a `tasks` row with a new flag.
- A generic e-signature feature reusable outside QA reports (no new
  shared "signature" subsystem — this phase's signing flow is
  QA-report-specific, same way quotes' accept/reject is quote-specific).
- Retroactively tagging every historically uploaded photo — existing
  `project_photos` rows simply have `qaStatus: null` (untagged) and
  `checklistItemId: null` (unlinked) forever unless someone tags them
  by hand; no backfill migration.

## Anti-goals (would-ship-but-shouldn't)

- AI-generating checklist items with no connection to what was actually
  quoted — if the project has no originating quote (a project created
  directly, never from a quote — confirmed possible:
  `projects.customerId`/`customerAddressId` are nullable per
  `db/schema.ts:223-224`'s own comment, "existing projects predate the
  CRM"), the generator must say so and let the owner write checklist
  items manually, never invent generic ones with no grounding.
- Letting version-locking be bypassable by editing a photo's tag
  directly — every write path that touches a checklist item or a photo
  tagged to one must check the owning checklist's status, the same way
  every quote mutation already checks `status !== "draft"`.
- A stale-QA flag that fires on every project, drowning the signal —
  it must only fire for a project that is `"active"`
  (`projects.status`, `db/schema.ts:217`), never `"planned"` or
  `"completed"`, where a QA report would be meaningless either too
  early or moot.

## Approaches considered

**Checklist item storage — two options:**
1. **Reuse `tasks` with a new `isQaItem` flag** (rejected) — `tasks`
   has no link to a quote, no version concept, and is already a
   general-purpose project task list shown on its own "Opgaver" tab;
   overloading it with QA semantics would leak QA-specific fields
   (checklist version, linked photos) into an unrelated feature.
2. **New `qaChecklists`/`qaChecklistItems` tables, versioned like
   quotes** (chosen) — a QA report is conceptually identical to a quote
   in shape (a versioned document sent to a customer who responds via a
   token), so it reuses that exact shape rather than inventing a new
   one: `version`, `status` (`draft`/`sent`/`signed`), `accessToken`,
   `sentAt`, and `signedAt`/`signedByName`/`signedByIp` mirroring
   `respondedAt`/`respondedByName`/`respondedByIp` precisely.

**Photo QA status vs. task/extra-work tagging — two options:**
1. **Fold `qaStatus` and `checklistItemId` into the existing
   taskId/extraWorkCaseId mutual-exclusivity CHECK constraint**
   (rejected) — those two answer "what does this photo document",
   while QA tagging answers "what did review find" — orthogonal
   questions. A photo proving a task is done could *also* be the
   checklist item's own evidence photo; forcing exclusivity would block
   that legitimate case.
2. **`qaStatus` and `checklistItemId` as independent, unconstrained
   nullable columns** (chosen) — both default to `null` (untagged) for
   every photo uploaded before this phase and for any photo never run
   through QA review, changing nothing about today's upload flow.

**Before/after pairing — two options:**
1. **A new join table** (rejected) — a pairing is a single optional
   pointer, not a many-to-many relationship; a join table is
   over-structure for one nullable self-reference.
2. **`projectPhotos.pairedPhotoId`, nullable, self-referencing, set only
   on the later "after" photo** (chosen) — one-directional by
   convention (the repair photo points back to the deviation it fixes),
   so "does this deviation have a documented fix" is a simple reverse
   lookup (`pairedPhotoId = this photo's id`), with no ambiguity about
   which end owns the link.

## Data model additions

All additive:

- `qaChecklists` (new table): `id`, `organizationId`, `projectId`,
  `version: integer, default 1`,
  `status: pgEnum("qa_checklist_status", ["draft", "sent", "signed"]), default "draft"`,
  `accessToken: text, unique, nullable`, `sentAt: timestamp, nullable`,
  `signedAt: timestamp, nullable`, `signedByName: text, nullable`,
  `signedByIp: text, nullable`, `createdAt`.
- `qaChecklistItems` (new table): `id`, `organizationId`,
  `checklistId: integer, references qaChecklists.id`,
  `description: text, not null`, `position: integer, not null`,
  `createdAt`.
- `projectPhotos.qaStatus: pgEnum("photo_qa_status", ["ok", "deviation", "not_relevant"]), nullable`.
- `projectPhotos.checklistItemId: integer, nullable, references qaChecklistItems.id`.
- `projectPhotos.pairedPhotoId: integer, nullable, references projectPhotos.id` —
  set on a repair/"after" photo, pointing at the deviation/"before"
  photo it resolves.

No change to any existing column, to `tasks`, or to the mutual-
exclusivity CHECK constraint already governing `taskId`/`extraWorkCaseId`.

## Where it hooks in

- **AI checklist generation**: a new `lib/ai/qa-checklist-draft.ts`,
  structurally identical to Phase B's `lib/ai/quote-draft.ts` (lazy
  Anthropic client, `isAiDraftingConfigured()`-style guard, zod-validated
  structured output, one retry then a clear Danish error). Its grounding
  input is the project's originating quote's line items — found by
  walking from the project to the quote that carries
  `quotes.projectId = <this project>` (the existing link `acceptQuoteByToken`
  already creates) — not the org-wide history Phase B's drafter uses,
  since a QA checklist is specific to *this* project's own scope of
  work. A project with no originating quote returns a clear "intet
  tilbud at udlede tjekliste fra — udfyld punkterne manuelt" result,
  never a generic fallback list.
- **Version-locking**: every write to a `qaChecklistItems` row or to a
  photo's `qaStatus`/`checklistItemId` first loads the owning
  `qaChecklists` row and throws
  `QA_CHECKLIST_NOT_DRAFT = "Kun kladder kan redigeres"` (same message
  as quotes' own `QUOTE_NOT_DRAFT`) if `status !== "draft"`. Starting a
  new version after `"sent"`/`"signed"` copies the prior version's items
  (unanswered ones; answered/tagged ones stay historical on the old
  version) into a fresh `draft` row — mirroring `createNewVersion`'s
  shape, not its literal code.
- **E-signature**: a new public page `app/qa-underskrift/[token]/page.tsx`,
  genuinely session-less exactly like `app/tilbud-svar/[token]/page.tsx`
  — `getQaChecklistByToken(token)` (no `AppSession`) and
  `signQaChecklistByToken(token, signedByName, signedByIp)`, which sets
  `status: "signed"` guarded by the same `WHERE accessToken = ? AND status = 'sent'`
  exactly-once pattern `acceptQuoteByToken` already uses, for the same
  concurrency-safety reason.
- **Missing-photo enforcement**: computed, not stored — a checklist
  item with zero photos where `checklistItemId` equals its id is
  "missing a photo"; shown as a visible flag on the owner's QA tab and
  blocking the "Send rapport" action (sending with missing photos is
  refused with a specific error naming which items are incomplete,
  rather than a silent partial send).
- **Stale-QA flag**: a new `getStaleQaProjectIds(session)` in
  `lib/data/photos.ts` (or a new `lib/data/qa-checklists.ts`, decided at
  plan time) — a project is stale when `status === "active"` and either
  no `qaChecklists` row exists at all, or its latest version's
  `status === "sent"` with `sentAt` older than a fixed threshold
  (follow Phase B/quotes' own named-constant convention,
  `QA_STALE_THRESHOLD_DAYS`, rather than a bare literal). Shown as a
  badge on the owner's project list, same visual slot
  `getOverdueQuoteFollowUps`-style badges already use elsewhere.

## What's left to the builder

- The exact Danish copy for every new label (tri-state tag buttons,
  "Send rapport" confirmation, the stale-QA badge text, the e-signature
  page's own copy).
- `QA_STALE_THRESHOLD_DAYS`'s exact value (a reasonable default — e.g.
  7 — stated plainly in the plan rather than invented silently).
- The exact UI placement of before/after pairing (e.g. a "Par med
  rettet billede" action on a deviation-tagged photo, opening a picker
  over the project's own photo list).
- Whether `getStaleQaProjectIds` lives in `lib/data/photos.ts` or a new
  `lib/data/qa-checklists.ts` — the plan should decide this once it
  also places the checklist CRUD functions, keeping QA-report logic in
  one file rather than split arbitrarily.
