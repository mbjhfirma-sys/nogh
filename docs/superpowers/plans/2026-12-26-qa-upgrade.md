# QA / Photo Tab Upgrade Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a versioned, sendable QA checklist (optionally AI-drafted
from the project's originating quote) with tri-state photo tagging,
missing-photo enforcement, before/after repair pairing, version-locking,
customer e-signature, and a stale-QA flag on the project list.

**Architecture:** New `qaChecklists`/`qaChecklistItems` tables, versioned
and token-sent exactly like `quotes`; three new nullable columns on
`projectPhotos` (`qaStatus`, `checklistItemId`, `pairedPhotoId`); a new
`lib/data/qa-checklists.ts` for checklist CRUD/send/sign (owner-only,
mirroring `lib/data/quotes.ts`'s shape); photo tagging extends the
existing `lib/data/photos.ts` (owner-or-assigned-carpenter, via
`getProjectDetail`, unchanged from today).

**Tech Stack:** Drizzle ORM / Postgres (Neon), Next.js 15 Server
Components + Server Actions, `@anthropic-ai/sdk` (reuse Phase B's
`lib/ai/quote-draft.ts` conventions — see Task 4), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-26-qa-upgrade-design.md`

## Global Constraints

- Checklist CRUD, AI-generation, send, and new-version creation are
  **owner-only** (`requireOwner`, matching every function in
  `lib/data/quotes.ts` — a QA report is a customer-facing document,
  same category as a quote). Photo **tagging**
  (`qaStatus`/`checklistItemId`/`pairedPhotoId`) stays
  **owner-or-assigned-carpenter**, going through the existing
  `getProjectDetail(session, projectId)` check `lib/data/photos.ts`
  already uses for every read and write — do not add a `requireOwner`
  to photo tagging; that would be a regression for carpenters who
  already tag/upload today.
- Every mutation to a checklist item, or to a photo's
  `qaStatus`/`checklistItemId`, must load the owning `qaChecklists` row
  first and throw `QA_CHECKLIST_NOT_DRAFT` when its `status !== "draft"`
  — no write path may bypass version-locking.
- `projectPhotos.qaStatus`, `.checklistItemId`, `.pairedPhotoId` all
  default to `null`; every photo uploaded before this phase, and every
  photo never run through QA review, is completely unaffected.
- AI checklist generation never fabricates items with no grounding: a
  project with no originating quote returns a specific "no quote to
  draft from" result the UI surfaces as a message, never a generic
  invented checklist.
- The e-signature public page/route is genuinely session-less
  (no `AppSession`), following `app/tilbud-svar/[token]`'s exact
  conventions: an opaque `accessToken` is the sole authorization
  boundary, and signing is guarded by the same
  `WHERE accessToken = ? AND status = 'sent'` exactly-once pattern
  `acceptQuoteByToken` uses.
- All UI copy in Danish; code/comments/identifiers in English.
- Before running `npm run db:migrate` (DB-mutating), print and confirm
  the exact `DATABASE_URL` host first — must be nogh-platform's own dev
  DB (`ep-summer-credit-bol7ki8h-pooler`), never Normann & Hansen's.

## Review Focus

- A carpenter (not the owner) calls any checklist-CRUD/send/AI-generate
  function: every one must throw "Not authorized", the same as any
  other `requireOwner`-gated function in this codebase (Task 1/3/4's
  tests).
- A carpenter assigned to the project tags a photo's `qaStatus` on a
  checklist whose `status` is `"sent"` (locked): the write must throw
  `QA_CHECKLIST_NOT_DRAFT`, proving version-locking applies to the
  carpenter-facing tagging path too, not just owner-only functions
  (Task 2's test).
- A project created directly (never from an accepted quote — `projects`
  rows predating the CRM can have `customerId: null`, and even a
  CRM-linked project may simply never have had a quote accepted into
  it): AI checklist generation on it must return the "no quote to draft
  from" result, never a fabricated list (Task 4's test).
- Sending a checklist where at least one item has zero tagged photos:
  `sendQaChecklist` must refuse and name the incomplete item(s), never
  silently send a partial report (Task 3's test).
- The stale-QA flag must never fire for a `"planned"` or `"completed"`
  project, only an `"active"` one with no checklist or an overdue
  unsigned one (Task 7's test).

---

### Task 1: Schema, checklist CRUD, and photo-tagging extension

**Files:**
- Modify: `db/schema.ts`
- Create: `lib/data/qa-checklists.ts`
- Modify: `lib/data/photos.ts` (`updatePhotoTag`)
- Test: `lib/data/qa-checklists.test.ts`, `lib/data/photos.test.ts`

**Interfaces:**
- Produces: `qaChecklists`/`qaChecklistItems` tables and the three
  `projectPhotos` columns exactly as specified in the design doc's Data
  Model section. `QaChecklist`/`QaChecklistItem` — new exported type
  aliases in `lib/data/qa-checklists.ts`,
  `export type QaChecklist = typeof qaChecklists.$inferSelect;` and the
  same shape for `QaChecklistItem`, following `lib/data/quotes.ts:70-71`'s
  `Quote`/`QuoteLineItem` convention.
  `createQaChecklist(session: AppSession, projectId: number): Promise<QaChecklist>`
  (owner-only; creates an empty `draft` version-1 checklist for the
  project — throws if one already exists in a non-terminal state, i.e.
  a `draft` or `sent` checklist already exists for this project; a
  `signed` one does not block a later new checklist/version);
  `addChecklistItem(session: AppSession, checklistId: number, description: string): Promise<QaChecklistItem>`
  (owner-only; throws `QA_CHECKLIST_NOT_DRAFT` if locked);
  `getChecklistDetail(session: AppSession, checklistId: number): Promise<QaChecklist & { items: QaChecklistItem[] }>`
  (owner-only read);
  `listChecklistsForProject(session: AppSession, projectId: number): Promise<QaChecklist[]>` (owner-only).
  `ProjectPhoto` — a new exported type alias in `lib/data/photos.ts`,
  `export type ProjectPhoto = typeof projectPhotos.$inferSelect;`,
  following the exact `Quote`/`QuoteLineItem` convention already in
  `lib/data/quotes.ts:70-71` (no such alias exists yet in `photos.ts` —
  every function there currently returns an inferred shape with no
  named type; add it here since Task 3 needs to reference the type).
  `updatePhotoTag(session: AppSession, photoId: number, data: { qaStatus?: "ok" | "deviation" | "not_relevant" | null; checklistItemId?: number | null; pairedPhotoId?: number | null }): Promise<ProjectPhoto>`
  in `lib/data/photos.ts` — owner-or-assigned-carpenter via
  `getProjectDetail`, same as every other function in that file; throws
  `QA_CHECKLIST_NOT_DRAFT` (imported from `qa-checklists.ts`) when
  `data.checklistItemId` (or the photo's existing one, when only
  `qaStatus`/`pairedPhotoId` changes) belongs to a non-draft checklist.
- Consumes: `getProjectDetail` (`lib/data/projects.ts`).

- [ ] **Step 1: Write the failing tests**

```typescript
test("createQaChecklist is owner-only", async () => {
  await expect(createQaChecklist(carpenterSession, projectId)).rejects.toThrow("Not authorized");
});

test("createQaChecklist creates an empty draft, version 1", async () => {
  const checklist = await createQaChecklist(ownerSession, projectId);
  expect(checklist.version).toBe(1);
  expect(checklist.status).toBe("draft");
});

test("createQaChecklist throws when a draft or sent checklist already exists for the project", async () => {
  await createQaChecklist(ownerSession, projectId);
  await expect(createQaChecklist(ownerSession, projectId)).rejects.toThrow();
});

test("addChecklistItem throws QA_CHECKLIST_NOT_DRAFT once the checklist is no longer a draft", async () => {
  const checklist = await createQaChecklist(ownerSession, projectId);
  await db.update(qaChecklists).set({ status: "sent" }).where(eq(qaChecklists.id, checklist.id)); // test-only direct write to set up the locked state
  await expect(addChecklistItem(ownerSession, checklist.id, "Tjek fundament")).rejects.toThrow(QA_CHECKLIST_NOT_DRAFT);
});

test("updatePhotoTag lets an assigned carpenter tag their own photo's qaStatus", async () => {
  const checklist = await createQaChecklist(ownerSession, projectId);
  const item = await addChecklistItem(ownerSession, checklist.id, "Tjek fundament");
  const photo = await createProjectPhoto(carpenterSession, projectId, { blobUrl: "https://example/a.jpg" });
  const tagged = await updatePhotoTag(carpenterSession, photo.id, { qaStatus: "ok", checklistItemId: item.id });
  expect(tagged.qaStatus).toBe("ok");
  expect(tagged.checklistItemId).toBe(item.id);
});

test("updatePhotoTag throws QA_CHECKLIST_NOT_DRAFT when the target checklist item's checklist is locked", async () => {
  const checklist = await createQaChecklist(ownerSession, projectId);
  const item = await addChecklistItem(ownerSession, checklist.id, "Tjek fundament");
  await db.update(qaChecklists).set({ status: "sent" }).where(eq(qaChecklists.id, checklist.id));
  const photo = await createProjectPhoto(carpenterSession, projectId, { blobUrl: "https://example/a.jpg" });
  await expect(updatePhotoTag(carpenterSession, photo.id, { checklistItemId: item.id })).rejects.toThrow(QA_CHECKLIST_NOT_DRAFT);
});
```

- [ ] **Step 2: Run, confirm fail**

- [ ] **Step 3: Add the schema** (two new tables, three new `projectPhotos`
  columns, two new `pgEnum`s) exactly as specified in the design doc.

- [ ] **Step 4: Generate and apply the migration**

```bash
npm run db:generate
```
Confirm the printed `DATABASE_URL` host is nogh-platform's own
(`ep-summer-credit-bol7ki8h-pooler`), then:
```bash
npm run db:migrate
```

- [ ] **Step 5: Implement `lib/data/qa-checklists.ts`**, following
  `lib/data/quotes.ts`'s local `requireOwner` convention (duplicated,
  not imported), exporting `QA_CHECKLIST_NOT_DRAFT` as a constant.

- [ ] **Step 6: Implement `updatePhotoTag` in `lib/data/photos.ts`**,
  checking the owning checklist's status via a small local helper that
  queries `qaChecklistItems` joined to `qaChecklists` for the relevant
  `checklistItemId` (import `QA_CHECKLIST_NOT_DRAFT` from
  `qa-checklists.ts`, do not redefine it).

- [ ] **Step 7: Run the tests, confirm they pass**

```bash
npx dotenv -e .env.local -- npx vitest run lib/data/qa-checklists.test.ts lib/data/photos.test.ts
```

- [ ] **Step 8: Commit**

```bash
git add db/schema.ts lib/data/qa-checklists.ts lib/data/qa-checklists.test.ts lib/data/photos.ts lib/data/photos.test.ts drizzle/
git commit -m "feat: add QA checklist tables and tri-state photo tagging"
```

---

### Task 2: New checklist versions

**Files:**
- Modify: `lib/data/qa-checklists.ts` (`createNewChecklistVersion`)
- Test: `lib/data/qa-checklists.test.ts`

**Interfaces:**
- Produces: `createNewChecklistVersion(session: AppSession, checklistId: number): Promise<QaChecklist>`
  (owner-only; throws if the source checklist is still `"draft"` — same
  shape as `createNewVersion`'s own `DRAFT_HAS_NO_NEW_VERSION` guard in
  `lib/data/quotes.ts:259`; copies the source's items, unlinked from any
  photo tagging, into a new `draft`, `version: source.version + 1` row).

- [ ] **Step 1: Write the failing tests**

```typescript
test("createNewChecklistVersion throws when the source is still a draft", async () => {
  const checklist = await createQaChecklist(ownerSession, projectId);
  await expect(createNewChecklistVersion(ownerSession, checklist.id)).rejects.toThrow();
});

test("createNewChecklistVersion copies items into a fresh draft, version incremented", async () => {
  const checklist = await createQaChecklist(ownerSession, projectId);
  await addChecklistItem(ownerSession, checklist.id, "Tjek fundament");
  await db.update(qaChecklists).set({ status: "sent" }).where(eq(qaChecklists.id, checklist.id));
  const next = await createNewChecklistVersion(ownerSession, checklist.id);
  expect(next.version).toBe(2);
  expect(next.status).toBe("draft");
  const detail = await getChecklistDetail(ownerSession, next.id);
  expect(detail.items.map((i) => i.description)).toEqual(["Tjek fundament"]);
});
```

- [ ] **Step 2: Run, confirm fail**

- [ ] **Step 3: Implement `createNewChecklistVersion`**

- [ ] **Step 4: Run, confirm pass**

- [ ] **Step 5: Commit**

```bash
git add lib/data/qa-checklists.ts lib/data/qa-checklists.test.ts
git commit -m "feat: add QA checklist versioning"
```

---

### Task 3: Send, missing-photo enforcement, and e-signature

**Files:**
- Modify: `lib/data/qa-checklists.ts` (`sendQaChecklist`,
  `getQaChecklistByToken`, `signQaChecklistByToken`)
- Create: `app/qa-underskrift/[token]/page.tsx`,
  `app/qa-underskrift/[token]/actions.ts`, `app/qa-underskrift/not-found.tsx`
- Create: `components/qa/public-qa-view.tsx`, `components/qa/sign-form.tsx`
- Test: `lib/data/qa-checklists.test.ts`,
  `app/qa-underskrift/[token]/page.test.tsx`

**Interfaces:**
- Consumes: `APP_URL` (same env var `lib/data/quotes.ts` already reads
  for `sendQuote`'s customer-facing link).
- Produces:
  `sendQaChecklist(session: AppSession, checklistId: number): Promise<QaChecklist>`
  (owner-only; throws naming every item with zero tagged photos when any
  exist; otherwise generates `accessToken`
  (`randomBytes(32).toString("base64url")`, same call as `sendQuote`),
  sets `status: "sent"`, `sentAt: now`);
  `getQaChecklistByToken(token: string): Promise<(QaChecklist & { items: (QaChecklistItem & { photos: ProjectPhoto[] })[]; projectName: string; organizationName: string }) | null>`
  (no `AppSession` — session-less, mirrors `getQuoteByToken`);
  `signQaChecklistByToken(token: string, signedByName: string, signedByIp: string): Promise<QaChecklist>`
  (no `AppSession`; guarded `WHERE accessToken = ? AND status = 'sent'`
  exactly-once update, mirrors `acceptQuoteByToken`'s guard exactly,
  minus the `createProject` step — there is no project to create here).

- [ ] **Step 1: Write the failing tests for `sendQaChecklist`**

```typescript
test("sendQaChecklist refuses to send with an unphotographed item, naming it", async () => {
  const checklist = await createQaChecklist(ownerSession, projectId);
  await addChecklistItem(ownerSession, checklist.id, "Tjek fundament");
  await expect(sendQaChecklist(ownerSession, checklist.id)).rejects.toThrow(/Tjek fundament/);
});

test("sendQaChecklist succeeds once every item has at least one tagged photo", async () => {
  const checklist = await createQaChecklist(ownerSession, projectId);
  const item = await addChecklistItem(ownerSession, checklist.id, "Tjek fundament");
  const photo = await createProjectPhoto(ownerSession, projectId, { blobUrl: "https://example/a.jpg" });
  await updatePhotoTag(ownerSession, photo.id, { qaStatus: "ok", checklistItemId: item.id });
  const sent = await sendQaChecklist(ownerSession, checklist.id);
  expect(sent.status).toBe("sent");
  expect(sent.accessToken).not.toBeNull();
});
```

- [ ] **Step 2: Run, confirm fail**

- [ ] **Step 3: Implement `sendQaChecklist`**

- [ ] **Step 4: Run, confirm pass**

- [ ] **Step 5: Write the failing tests for the token-based read/sign**

```typescript
test("getQaChecklistByToken returns null for an unknown token", async () => {
  expect(await getQaChecklistByToken("not-a-real-token")).toBeNull();
});

test("signQaChecklistByToken is exactly-once", async () => {
  const checklist = await createQaChecklist(ownerSession, projectId);
  const item = await addChecklistItem(ownerSession, checklist.id, "Tjek fundament");
  const photo = await createProjectPhoto(ownerSession, projectId, { blobUrl: "https://example/a.jpg" });
  await updatePhotoTag(ownerSession, photo.id, { qaStatus: "ok", checklistItemId: item.id });
  const sent = await sendQaChecklist(ownerSession, checklist.id);
  await signQaChecklistByToken(sent.accessToken!, "Kunde Navn", "1.2.3.4");
  await expect(signQaChecklistByToken(sent.accessToken!, "Kunde Navn", "1.2.3.4")).rejects.toThrow();
});
```

- [ ] **Step 6: Run, confirm fail**

- [ ] **Step 7: Implement `getQaChecklistByToken`/`signQaChecklistByToken`**

- [ ] **Step 8: Run, confirm pass**

- [ ] **Step 9: Build the public page**, `app/qa-underskrift/[token]/page.tsx`,
  following `app/tilbud-svar/[token]/page.tsx`'s exact structure
  (`generateMetadata`, `cache`-wrapped loader, `notFound()` on a `null`
  result, a responded/signed-state branch vs. the sign form). Write its
  test the same way `app/tilbud-svar/[token]/page.test.tsx` is written.

- [ ] **Step 10: Run, confirm pass; run the full set of new/changed files**

```bash
npx dotenv -e .env.local -- npx vitest run lib/data/qa-checklists.test.ts app/qa-underskrift
```

- [ ] **Step 11: Commit**

```bash
git add lib/data/qa-checklists.ts lib/data/qa-checklists.test.ts app/qa-underskrift components/qa
git commit -m "feat: add QA checklist send, missing-photo enforcement, and e-signature"
```

---

### Task 4: AI checklist generation

**Files:**
- Create: `lib/ai/qa-checklist-draft.ts`
- Test: `lib/ai/qa-checklist-draft.test.ts`

**Interfaces:**
- Consumes: `quotes` table (reverse lookup by `projectId`); Phase B's
  `lib/ai/quote-draft.ts` conventions if that phase has already merged
  by the time this task runs (check whether `lib/ai/` exists in this
  worktree's current `main`-derived state before starting — if it does,
  reuse its lazy-client/`QuoteDraftError`-equivalent/retry-once pattern
  directly rather than re-deriving it; if it hasn't merged yet, write
  the same pattern independently here, since this phase does not block
  on Phase B merging first).
- Produces:
  `draftQaChecklistItems(organizationId: number, projectId: number): Promise<{ description: string }[] | { noQuote: true }>`.

- [ ] **Step 1: Write the failing tests**

```typescript
test("returns { noQuote: true } when the project has no originating quote", async () => {
  const result = await draftQaChecklistItems(organizationId, projectWithNoQuote.id);
  expect(result).toEqual({ noQuote: true });
});

test("drafts checklist items grounded in the project's originating quote's line items", async () => {
  // project created via acceptQuoteByToken from a quote with line items
  // "Gulvbrædder, eg" and "Isolering" - mock Anthropic's messages.create
  // to return a structured checklist referencing them
  const result = await draftQaChecklistItems(organizationId, projectFromQuote.id);
  expect(Array.isArray(result) ? result.length : 0).toBeGreaterThan(0);
});

test("throws the same configuration error as quote-draft when ANTHROPIC_API_KEY is unset", async () => {
  vi.stubEnv("ANTHROPIC_API_KEY", "");
  await expect(draftQaChecklistItems(organizationId, projectFromQuote.id)).rejects.toThrow();
});
```

- [ ] **Step 2: Run, confirm fail**

- [ ] **Step 3: Implement `draftQaChecklistItems`**: look up
  `quotes` where `projectId` equals the given project (limit 1); if none,
  return `{ noQuote: true }` immediately, before any AI call. Otherwise
  load that quote's line items and draft checklist items grounded in
  them, following whichever of the two paths Step 1's note above
  resolved to.

- [ ] **Step 4: Run, confirm pass**

- [ ] **Step 5: Commit**

```bash
git add lib/ai/qa-checklist-draft.ts lib/ai/qa-checklist-draft.test.ts
git commit -m "feat: add AI QA-checklist drafting grounded in the project's quote"
```

---

### Task 5: Owner UI — checklist, tagging, send

**Files:**
- Modify: `app/(owner)/projekter/[id]/kvalitetssikring/page.tsx`,
  `app/(owner)/projekter/[id]/kvalitetssikring/actions.ts`
- Modify: `components/projects/photo-gallery.tsx`
- Create: `components/qa/checklist-panel.tsx`
- Test: `components/qa/checklist-panel.test.tsx`,
  `components/projects/photo-gallery.test.tsx`,
  `app/(owner)/projekter/[id]/kvalitetssikring/actions.test.ts`

**Interfaces:**
- Consumes: everything from Tasks 1-4.
- Produces: `createQaChecklistAction`, `addChecklistItemAction`,
  `sendQaChecklistAction`, `draftQaChecklistItemsAction`,
  `updatePhotoTagAction` in the page's `actions.ts`, each following the
  existing `{ error?: string }`-result convention already used by
  `uploadPhotoAction` in that same file.

- [ ] **Step 1: Write the failing tests for the five new actions**

Follow `actions.test.ts`'s existing mocking convention for this
directory (check the file for how `uploadPhotoAction` is tested, and
mirror it for each new action - owner-only success case, and an error
case per action: no checklist exists yet, locked checklist, missing
photos on send, no-quote-to-draft-from).

- [ ] **Step 2: Run, confirm fail**

- [ ] **Step 3: Implement the five actions**

- [ ] **Step 4: Run, confirm pass**

- [ ] **Step 5: Write the failing tests for `ChecklistPanel`**

A new component rendering the active checklist's items, each showing: its
description, its tagged-photo count, a missing-photo flag when zero, and
(once the plan's own UI pass decides the exact layout) a "Generér med AI"
button when no items exist yet and the project's checklist is still
empty, showing the `{ noQuote: true }` message instead of a generic
empty state when that's what the drafter returns. A "Send rapport"
button, disabled with a visible reason while any item lacks a photo.

- [ ] **Step 6: Run, confirm fail**

- [ ] **Step 7: Implement `ChecklistPanel`**

- [ ] **Step 8: Write the failing tests for tri-state tagging in
  `PhotoGallery`**: each photo gets three tag buttons (OK/Afvigelse/Ikke
  relevant per the design's tri-state enum), reflecting and updating
  `qaStatus` via `updatePhotoTagAction`; a photo whose owning checklist
  is locked shows the tags read-only (no buttons), rather than letting a
  click silently fail.

- [ ] **Step 9: Run, confirm fail**

- [ ] **Step 10: Implement the tri-state tagging UI in `PhotoGallery`**,
  and wire `ChecklistPanel` into
  `app/(owner)/projekter/[id]/kvalitetssikring/page.tsx` alongside the
  existing `PhotoGallery` render.

- [ ] **Step 11: Run all three test files, confirm pass**

```bash
npx dotenv -e .env.local -- npx vitest run components/qa/checklist-panel.test.tsx components/projects/photo-gallery.test.tsx app/\(owner\)/projekter/\[id\]/kvalitetssikring
```

- [ ] **Step 12: Commit**

```bash
git add app/\(owner\)/projekter/\[id\]/kvalitetssikring components/projects/photo-gallery.tsx components/projects/photo-gallery.test.tsx components/qa
git commit -m "feat: add QA checklist panel and tri-state photo tagging to the owner Kvalitetssikring tab"
```

---

### Task 6: Before/after repair pairing

**Files:**
- Modify: `components/projects/photo-gallery.tsx`
- Test: `components/projects/photo-gallery.test.tsx`

**Interfaces:**
- Consumes: `updatePhotoTag`'s `pairedPhotoId` field (Task 1).

- [ ] **Step 1: Write the failing test**

A deviation-tagged photo (`qaStatus: "deviation"`) shows a "Par med
rettet billede" action opening a picker over the project's own photo
list (excluding itself); selecting one calls `updatePhotoTagAction`
with `pairedPhotoId` set on the *selected* (repair) photo pointing back
at the deviation photo, per the design's one-directional convention;
once paired, the deviation photo's card shows a visible "Rettet"
indicator with a link/thumbnail to the paired repair photo.

- [ ] **Step 2: Run, confirm fail**

- [ ] **Step 3: Implement the pairing UI**

- [ ] **Step 4: Run, confirm pass**

- [ ] **Step 5: Commit**

```bash
git add components/projects/photo-gallery.tsx components/projects/photo-gallery.test.tsx
git commit -m "feat: add before/after repair pairing to photo tagging"
```

---

### Task 7: Stale-QA flag on the project list

**Files:**
- Modify: `lib/data/qa-checklists.ts` (`getStaleQaProjectIds`)
- Modify: `app/(owner)/projekter/page.tsx`,
  `components/projects/projects-list-client.tsx`
- Test: `lib/data/qa-checklists.test.ts`,
  `components/projects/projects-list-client.test.tsx`

**Interfaces:**
- Produces: `QA_STALE_THRESHOLD_DAYS = 7` (named constant, same
  convention as quotes' `QUOTE_FOLLOW_UP_DELAY_DAYS`);
  `getStaleQaProjectIds(session: AppSession): Promise<number[]>`
  (owner-only; every `"active"` project with either no `qaChecklists`
  row at all, or whose latest version is `"sent"` with
  `sentAt` older than `QA_STALE_THRESHOLD_DAYS` days ago and no
  `"signed"` status).

- [ ] **Step 1: Write the failing tests**

```typescript
test("flags an active project with no QA checklist at all", async () => {
  const stale = await getStaleQaProjectIds(ownerSession);
  expect(stale).toContain(activeProjectWithNoChecklist.id);
});

test("flags an active project whose sent checklist is overdue and unsigned", async () => {
  // create+send a checklist, then backdate sentAt past the threshold
  const stale = await getStaleQaProjectIds(ownerSession);
  expect(stale).toContain(projectId);
});

test("never flags a planned or completed project", async () => {
  const stale = await getStaleQaProjectIds(ownerSession);
  expect(stale).not.toContain(plannedProjectWithNoChecklist.id);
  expect(stale).not.toContain(completedProjectWithNoChecklist.id);
});

test("does not flag a project whose checklist is already signed", async () => {
  // send, backdate sentAt, then sign - must no longer be stale
  const stale = await getStaleQaProjectIds(ownerSession);
  expect(stale).not.toContain(projectId);
});
```

- [ ] **Step 2: Run, confirm fail**

- [ ] **Step 3: Implement `getStaleQaProjectIds`**

- [ ] **Step 4: Run, confirm pass**

- [ ] **Step 5: Write the failing test for the badge**: a project whose
  id is in the passed `staleProjectIds` prop shows a visible "QA
  mangler" badge in `ProjectsListClient`; one not in the list shows
  nothing extra.

- [ ] **Step 6: Run, confirm fail**

- [ ] **Step 7: Wire `getStaleQaProjectIds` into `page.tsx`** (fetched
  alongside the existing `getProjectsOverview`/`listCustomers` calls,
  passed as a new prop — `getProjectsOverview` itself is unchanged) and
  render the badge in `ProjectsListClient`.

- [ ] **Step 8: Run, confirm pass; then run the full suite**

```bash
npm test
```

- [ ] **Step 9: Commit**

```bash
git add lib/data/qa-checklists.ts lib/data/qa-checklists.test.ts app/\(owner\)/projekter/page.tsx components/projects/projects-list-client.tsx components/projects/projects-list-client.test.tsx
git commit -m "feat: add a stale-QA flag to the project list"
```
