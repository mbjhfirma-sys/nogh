# Quote Upgrades: AI Drafting + Tracked Send Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add AI-drafted quote line items (grounded in the organization's
own past quotes), tracked-send view counting, grouped line-item
sections, and a small fixed set of visual templates — all additive on
top of tilbud-foundation's existing quote system.

**Architecture:** New nullable/defaulted columns on `quotes` and
`quoteLineItems` (no new tables); a new `lib/ai/quote-draft.ts` module
calling Claude via `@anthropic-ai/sdk`, grounded by a same-organization
text-similarity query over past `quoteLineItems`; a single
fire-and-forget view-count update on the existing session-less public
page; template/section rendering branches added to the existing
`lib/quote-pdf.tsx` and `components/quotes/public-quote-view.tsx`
rather than new files.

**Tech Stack:** Drizzle ORM / Postgres (Neon), Next.js 15 Server
Components + Server Actions, `@anthropic-ai/sdk` (new dependency),
`@react-pdf/renderer` (existing), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-26-quote-upgrades-design.md`

## Global Constraints

- Every new column is additive with a safe default — no existing quote
  or line item changes behavior: `quotes.viewCount` defaults to `0`,
  `quotes.template` defaults to `"standard"` (today's one and only
  layout), `quoteLineItems.sectionName` defaults to `null` (renders
  ungrouped, exactly as today), `quoteLineItems.needsPricing` defaults
  to `false`.
- `costPricePerUnit` must never reach `components/quotes/public-quote-view.tsx`
  or any customer-facing surface — confirmed already true today
  (`public-quote-view.tsx:27` destructures it out); every change in this
  plan that touches that component must preserve this.
- AI drafting is additive to `createQuote`/`updateQuoteDraft` — never a
  required step. A missing `ANTHROPIC_API_KEY`, an API error, or a
  malformed model response must never block, corrupt, or partially apply
  to manual quote creation/editing; the owner sees a clear Danish error
  toast and the quote draft is otherwise untouched.
- AI drafting never invents a price with no grounding in the
  organization's own past `quoteLineItems`. When the similarity query
  finds no match for a proposed line, that line is inserted with
  `costPricePerUnit: 0, sellPricePerUnit: 0, needsPricing: true` — never
  a plausible-looking guessed number.
- The public page at `app/tilbud-svar/[token]/page.tsx` stays genuinely
  session-less: the new view-tracking write takes only the already-
  resolved `token` of an already-found quote, adds no new lookup, and
  changes nothing about what the page returns to the browser.
- Role/authorization is unchanged throughout: every new owner-only
  function uses the existing `requireOwner(session)` pattern already
  used by every other function in `lib/data/quotes.ts`.
- All UI copy in Danish; code/comments/identifiers in English.
- Before running `npm run db:migrate` (DB-mutating), print and confirm
  the exact `DATABASE_URL` host first — must be nogh-platform's own dev
  DB (`ep-summer-credit-bol7ki8h-pooler`), never Normann & Hansen's.

## Review Focus

- A brand-new organization with zero prior quotes asks for an AI draft:
  every proposed line must come back with `needsPricing: true` and
  zero prices, never a fabricated plausible number (Task 5's test).
- The owner views their own just-sent quote via
  `app/(owner)/tilbud/[id]/page.tsx`: `viewCount` must stay `0` — only
  the public, token-based page increments it (Task 2's test).
- A quote created before this phase (no `sectionName` on any of its
  lines, `template: "standard"`): its PDF and public page must render
  pixel-equivalent to today's current output — ungrouped list, no
  section headings, no template-specific styling change (Task 3 and
  Task 4's tests).
- `createNewVersion` and `duplicateQuote` must carry `sectionName` and
  `needsPricing` forward from the source line items, not silently drop
  them — `copyLineItemValues` (`lib/data/quotes.ts:181-194`) names each
  field explicitly today and will keep doing so after this plan; a
  reviewer must check both new fields were added there, not just to
  `lineItemValues` (Task 1's test).
- A malformed or schema-invalid response from Claude (caught by the zod
  validation) must surface as one retry then a clean Danish error toast,
  never a half-applied set of line items on the quote (Task 5's test).

---

### Task 1: Schema additions and line-item copy-forward fix

**Files:**
- Modify: `db/schema.ts` (after `quoteLineItems`, ~line 530)
- Modify: `lib/data/quotes.ts` (`CreateQuoteInput`, `UpdateQuoteDraftInput`,
  `lineItemValues`, `copyLineItemValues`)
- Test: `lib/data/quotes.test.ts`

**Interfaces:**
- Produces: `quoteTemplateEnum` (`pgEnum("quote_template", ["standard", "minimal", "detailed"])`);
  `quotes.viewCount: integer, not null, default 0`;
  `quotes.lastViewedAt: timestamp, nullable`;
  `quotes.template: quoteTemplateEnum, not null, default "standard"`;
  `quoteLineItems.sectionName: text, nullable`;
  `quoteLineItems.needsPricing: boolean, not null, default false`.
  `CreateQuoteInput["lineItems"][number]` gains
  `sectionName?: string | null` and `needsPricing?: boolean`.
- Consumes: nothing new — this task only extends existing types/functions.

- [ ] **Step 1: Write failing tests for the new fields round-tripping through create, duplicate, and new-version**

In `lib/data/quotes.test.ts`, alongside the existing `createQuote`/
`duplicateQuote`/`createNewVersion` tests:

```typescript
test("creates a quote with a sectioned, unpriced line item", async () => {
  const quote = await createQuote(ownerSession, {
    ...baseInput,
    lineItems: [
      { description: "Gulvbrædder", category: null, quantity: 10, unit: "m2",
        costPricePerUnit: 0, sellPricePerUnit: 0,
        sectionName: "Materialer", needsPricing: true },
    ],
  });
  const detail = await getQuoteDetail(ownerSession, quote.id);
  expect(detail.lineItems[0].sectionName).toBe("Materialer");
  expect(detail.lineItems[0].needsPricing).toBe(true);
  expect(detail.template).toBe("standard");
  expect(detail.viewCount).toBe(0);
});

test("duplicateQuote carries sectionName and needsPricing forward", async () => {
  const source = await createQuote(ownerSession, {
    ...baseInput,
    lineItems: [{ ...baseLineItem, sectionName: "Arbejdsløn", needsPricing: true }],
  });
  const copy = await duplicateQuote(ownerSession, source.id, otherCustomer.id);
  const detail = await getQuoteDetail(ownerSession, copy.id);
  expect(detail.lineItems[0].sectionName).toBe("Arbejdsløn");
  expect(detail.lineItems[0].needsPricing).toBe(true);
});

test("createNewVersion carries sectionName and needsPricing forward", async () => {
  const source = await createQuote(ownerSession, {
    ...baseInput,
    lineItems: [{ ...baseLineItem, sectionName: "Materialer", needsPricing: false }],
  });
  await sendQuote(ownerSession, source.id); // status must be non-draft before a new version
  const next = await createNewVersion(ownerSession, source.id);
  const detail = await getQuoteDetail(ownerSession, next.id);
  expect(detail.lineItems[0].sectionName).toBe("Materialer");
  expect(detail.lineItems[0].needsPricing).toBe(false);
});
```

- [ ] **Step 2: Run the tests, confirm they fail** (unknown fields / columns don't exist yet)

- [ ] **Step 3: Add the enum and five columns to `db/schema.ts`**

Add `quoteTemplateEnum` near the other `pgEnum` declarations
(`db/schema.ts:18-26`'s style). Add the three `quotes` columns after
`updatedAt` (`:504`) and the two `quoteLineItems` columns after
`sellPricePerUnit` (`:524`), exactly as typed in Interfaces above.

- [ ] **Step 4: Generate and apply the migration**

```bash
npm run db:generate
```
Confirm the printed `DATABASE_URL` host is nogh-platform's own
(`ep-summer-credit-bol7ki8h-pooler`), then:
```bash
npm run db:migrate
```

- [ ] **Step 5: Extend `CreateQuoteInput`/`UpdateQuoteDraftInput` and `lineItemValues`**

Add `sectionName?: string | null` and `needsPricing?: boolean` to the
`lineItems` element type (`:78-85`). In `lineItemValues` (`:94-106`),
add `sectionName: item.sectionName ?? undefined, needsPricing: item.needsPricing ?? false`
to the mapped object, matching the existing `category`/`unit`
optional-field convention in that function.

- [ ] **Step 6: Extend `copyLineItemValues` to carry the two new fields**

In `copyLineItemValues` (`:181-194`), add `sectionName: item.sectionName`
and `needsPricing: item.needsPricing` to the mapped object passed into
`lineItemValues` — this is the function both `createNewVersion` and
`duplicateQuote` go through, and it names each field explicitly rather
than spreading the row, so a field left off here is silently dropped on
every copy.

- [ ] **Step 7: Run the tests, confirm they pass**

```bash
npx dotenv -e .env.local -- npx vitest run lib/data/quotes.test.ts
```

- [ ] **Step 8: Commit**

```bash
git add db/schema.ts lib/data/quotes.ts lib/data/quotes.test.ts drizzle/
git commit -m "feat: add view-tracking, template, and section columns to quotes"
```

---

### Task 2: Tracked send — view counting

**Files:**
- Modify: `lib/data/quotes.ts` (new `recordQuoteView`)
- Modify: `app/tilbud-svar/[token]/page.tsx`
- Modify: `app/(owner)/tilbud/[id]/page.tsx` (view-count badge)
- Test: `lib/data/quotes.test.ts`, `app/tilbud-svar/[token]/page.test.tsx`

**Interfaces:**
- Produces: `recordQuoteView(token: string): Promise<void>` in
  `lib/data/quotes.ts` — no `AppSession` parameter, matching
  `getQuoteByToken`'s own session-less signature (`:773`). Never throws:
  an unmatched token (already-superseded or unknown) updates zero rows
  and returns normally, same as a no-op.
- Consumes: `getQuoteByToken`'s existing return shape (`:773-803`).

- [ ] **Step 1: Write the failing test for `recordQuoteView`**

```typescript
test("recordQuoteView increments viewCount and sets lastViewedAt", async () => {
  const quote = await createQuote(ownerSession, baseInput);
  await sendQuote(ownerSession, quote.id);
  const sent = await getQuoteDetail(ownerSession, quote.id);
  await recordQuoteView(sent.accessToken!);
  await recordQuoteView(sent.accessToken!);
  const detail = await getQuoteDetail(ownerSession, quote.id);
  expect(detail.viewCount).toBe(2);
  expect(detail.lastViewedAt).not.toBeNull();
});

test("recordQuoteView on an unknown token is a no-op, not a throw", async () => {
  await expect(recordQuoteView("not-a-real-token")).resolves.toBeUndefined();
});

test("getQuoteDetail (the owner page's own data call) never increments viewCount", async () => {
  const quote = await createQuote(ownerSession, baseInput);
  await sendQuote(ownerSession, quote.id);
  await getQuoteDetail(ownerSession, quote.id);
  await getQuoteDetail(ownerSession, quote.id);
  const detail = await getQuoteDetail(ownerSession, quote.id);
  expect(detail.viewCount).toBe(0);
});
```

- [ ] **Step 2: Run, confirm fail**

- [ ] **Step 3: Implement `recordQuoteView` in `lib/data/quotes.ts`**

```typescript
export async function recordQuoteView(token: string): Promise<void> {
  await db
    .update(quotes)
    .set({ viewCount: sql`${quotes.viewCount} + 1`, lastViewedAt: new Date() })
    .where(eq(quotes.accessToken, token));
}
```
(`sql` is already imported in this file for `nextQuoteNumber`-style
raw expressions — reuse that import.)

- [ ] **Step 4: Run, confirm pass**

- [ ] **Step 5: Wire it into the public page**

In `app/tilbud-svar/[token]/page.tsx`'s `PublicQuotePage`, after
`if (!quote) notFound();`, call `await recordQuoteView(token)`. Write a
test in `app/tilbud-svar/[token]/page.test.tsx` asserting
`recordQuoteView` is called once per render with the resolved token
(mock the module the same way the existing test file already mocks
`getQuoteByToken`), and that it is NOT called when `getQuoteByToken`
returns `null` (the `notFound()` branch).

- [ ] **Step 6: Run that test, confirm it passes; then add the owner-facing badge**

On `app/(owner)/tilbud/[id]/page.tsx`, render "Set {viewCount} gang(e),
senest {formatted lastViewedAt}" when `viewCount > 0`; render nothing
extra when it's `0`. Use the project's existing Danish date-formatting
convention for `lastViewedAt` (same `Intl.DateTimeFormat("da-DK", ...)`
pattern already used in `app/tilbud-svar/[token]/page.tsx:9`).

- [ ] **Step 7: Run the full quotes-related test suite, confirm green**

```bash
npx dotenv -e .env.local -- npx vitest run lib/data/quotes.test.ts app/tilbud-svar app/\(owner\)/tilbud
```

- [ ] **Step 8: Commit**

```bash
git add lib/data/quotes.ts lib/data/quotes.test.ts app/tilbud-svar app/\(owner\)/tilbud
git commit -m "feat: track and show sent-quote view counts"
```

---

### Task 3: Grouped line-item sections

**Files:**
- Modify: `components/quotes/quote-editor.tsx`
- Modify: `lib/quote-pdf.tsx`
- Modify: `components/quotes/public-quote-view.tsx`
- Test: `components/quotes/quote-editor.test.tsx`, `lib/quote-pdf.test.ts`,
  `components/quotes/public-quote-view.test.tsx`

**Interfaces:**
- Consumes: `quoteLineItems.sectionName` (Task 1).
- Produces: a shared grouping helper — write it once, in `lib/quote-calculations.ts`
  (already the home of shared quote math per its existing role), as
  `groupLineItemsBySection<T extends { sectionName: string | null; position: number }>(items: T[]): { sectionName: string | null; items: T[] }[]`,
  preserving each group's items in their existing `position` order and
  ordering groups by the position of their first item (so a quote with
  no `sectionName` on any line produces exactly one group with
  `sectionName: null`, iterating identically to today's flat list).

- [ ] **Step 1: Write the failing test for `groupLineItemsBySection`**

```typescript
test("groups items by sectionName, preserving position order", () => {
  const items = [
    { position: 0, sectionName: "Materialer" },
    { position: 1, sectionName: null },
    { position: 2, sectionName: "Materialer" },
  ];
  expect(groupLineItemsBySection(items)).toEqual([
    { sectionName: "Materialer", items: [items[0], items[2]] },
    { sectionName: null, items: [items[1]] },
  ]);
});

test("a quote with no sectionName on any line produces one ungrouped group", () => {
  const items = [{ position: 0, sectionName: null }, { position: 1, sectionName: null }];
  expect(groupLineItemsBySection(items)).toEqual([{ sectionName: null, items }]);
});
```

- [ ] **Step 2: Run, confirm fail**

- [ ] **Step 3: Implement `groupLineItemsBySection` in `lib/quote-calculations.ts`**

- [ ] **Step 4: Run, confirm pass; commit this helper alone**

```bash
git add lib/quote-calculations.ts lib/quote-calculations.test.ts
git commit -m "feat: add groupLineItemsBySection helper"
```

- [ ] **Step 5: Write the failing render tests for the three consumers**

In `lib/quote-pdf.test.ts`: a quote with two line items sharing a
`sectionName` renders one section heading above both; a quote with no
`sectionName` on any line renders with no heading at all, byte-identical
to the existing pre-this-task snapshot/assertions already in that file.
Same two cases in `components/quotes/public-quote-view.test.tsx`. In
`components/quotes/quote-editor.test.tsx`: editing a line item's section
field groups it under a heading in the editor's list; leaving it blank
keeps it in the ungrouped group at the top.

- [ ] **Step 6: Run, confirm fail**

- [ ] **Step 7: Wire `groupLineItemsBySection` into `lib/quote-pdf.tsx`'s `QuotePdfDocument`**

Render one heading row per non-null-section group (skip the heading for
`sectionName: null`), each group's rows following beneath it in their
existing row layout.

- [ ] **Step 8: Wire it into `components/quotes/public-quote-view.tsx`**, same grouping rule,
  consistent with that component's existing styling tokens.

- [ ] **Step 9: Add a section-name field to each line item row in `components/quotes/quote-editor.tsx`**,
  grouping the displayed rows by `groupLineItemsBySection` the same way,
  with a text input (optional, Danish placeholder e.g. "Sektion
  (valgfri)") per row that writes back to that item's `sectionName`.

- [ ] **Step 10: Run all three test files, confirm pass**

```bash
npx dotenv -e .env.local -- npx vitest run lib/quote-pdf.test.ts components/quotes/public-quote-view.test.tsx components/quotes/quote-editor.test.tsx
```

- [ ] **Step 11: Commit**

```bash
git add components/quotes/quote-editor.tsx components/quotes/quote-editor.test.tsx lib/quote-pdf.tsx lib/quote-pdf.test.ts components/quotes/public-quote-view.tsx components/quotes/public-quote-view.test.tsx
git commit -m "feat: render grouped line-item sections in editor, PDF, and public view"
```

---

### Task 4: Visual templates

**Files:**
- Modify: `components/quotes/send-quote-dialog.tsx`
- Modify: `lib/data/quotes.ts` (`sendQuote` persists the chosen template)
- Modify: `lib/quote-pdf.tsx`, `components/quotes/public-quote-view.tsx`
  (branch on `template`)
- Test: `components/quotes/send-quote-dialog.test.tsx`,
  `lib/data/quotes.test.ts`, `lib/quote-pdf.test.ts`,
  `components/quotes/public-quote-view.test.tsx`

**Interfaces:**
- Consumes: `quotes.template` (Task 1).
- Produces: `sendQuote(session, quoteId, template?: "standard" | "minimal" | "detailed")` —
  new optional third parameter, defaulting to the quote's current
  `template` value (i.e. `"standard"` for any quote created before this
  task) when omitted, so every existing call site compiles unchanged.

- [ ] **Step 1: Write the failing test for `sendQuote`'s new parameter**

```typescript
test("sendQuote persists the chosen template", async () => {
  const quote = await createQuote(ownerSession, baseInput);
  const sent = await sendQuote(ownerSession, quote.id, "minimal");
  expect(sent.template).toBe("minimal");
});

test("sendQuote with no template argument keeps the quote's existing default", async () => {
  const quote = await createQuote(ownerSession, baseInput);
  const sent = await sendQuote(ownerSession, quote.id);
  expect(sent.template).toBe("standard");
});
```

- [ ] **Step 2: Run, confirm fail**

- [ ] **Step 3: Add the parameter to `sendQuote` (`lib/data/quotes.ts:561`)**,
  including it in the `db.update(quotes).set({...})` call at `:631`
  only when explicitly passed (omit the key entirely when `undefined`,
  so the column's own existing value is left untouched rather than
  being overwritten back to its default).

- [ ] **Step 4: Run, confirm pass**

- [ ] **Step 5: Write the failing tests for template-branched rendering**

In `lib/quote-pdf.test.ts` and `public-quote-view.test.tsx`: a
`template: "standard"` quote renders identically to today's existing
assertions (regression pin); a `template: "minimal"` quote's rendered
output omits the category label and per-line unit text that
`"standard"` includes; a `template: "detailed"` quote's output includes
a subtotal row per section (use `groupLineItemsBySection` from Task 3)
that `"standard"` does not.

- [ ] **Step 6: Run, confirm fail**

- [ ] **Step 7: Implement the three branches in `lib/quote-pdf.tsx`** and
  **Step 8: in `components/quotes/public-quote-view.tsx`**, gated on the
  quote's `template` field, reusing each file's existing styling tokens.

- [ ] **Step 9: Run, confirm pass**

- [ ] **Step 10: Add a template selector to `components/quotes/send-quote-dialog.tsx`**

Three radio/segmented options with Danish labels (e.g. "Standard",
"Minimal", "Detaljeret"), defaulting to the quote's current `template`
value, passed through to the existing send action's call into
`sendQuote`. Write the failing test first: selecting "Minimal" and
confirming calls the send action with `"minimal"`.

- [ ] **Step 11: Run all four test files, confirm pass**

```bash
npx dotenv -e .env.local -- npx vitest run lib/data/quotes.test.ts lib/quote-pdf.test.ts components/quotes/public-quote-view.test.tsx components/quotes/send-quote-dialog.test.tsx
```

- [ ] **Step 12: Commit**

```bash
git add lib/data/quotes.ts lib/data/quotes.test.ts lib/quote-pdf.tsx lib/quote-pdf.test.ts components/quotes/public-quote-view.tsx components/quotes/public-quote-view.test.tsx components/quotes/send-quote-dialog.tsx components/quotes/send-quote-dialog.test.tsx
git commit -m "feat: add selectable quote visual templates"
```

---

### Task 5: AI drafting backend

**Files:**
- Create: `lib/ai/quote-draft.ts`
- Modify: `package.json` (add `@anthropic-ai/sdk`)
- Modify: `.env.example` (document `ANTHROPIC_API_KEY`)
- Test: `lib/ai/quote-draft.test.ts`

**Interfaces:**
- Produces:
  `isAiDraftingConfigured(): boolean` (true iff `process.env.ANTHROPIC_API_KEY` is set);
  `findSimilarLineItems(organizationId: number, jobDescription: string, limit?: number): Promise<QuoteLineItem[]>`;
  `draftQuoteLineItems(organizationId: number, jobDescription: string): Promise<{ description: string; category: string | null; quantity: number; unit: string | null; costPricePerUnit: number; sellPricePerUnit: number; sectionName: string | null; needsPricing: boolean }[]>` —
  throws a `QuoteDraftError` (new exported error class in this file,
  `message` always a Danish, user-facing string) when the API key is
  missing, the API call fails, or the response fails validation after
  one retry.
- Consumes: `QuoteLineItem` type and the `db`/`quoteLineItems`/`quotes`
  tables from `lib/data/quotes.ts` / `db/schema.ts`.

- [ ] **Step 1: Install the dependency**

```bash
npm install @anthropic-ai/sdk
```

- [ ] **Step 2: Add `ANTHROPIC_API_KEY=` to `.env.example`**, with a
  comment following the file's existing style (see `PUSHER_*`'s comment
  block): what it's for, which file reads it, what happens when unset
  (AI drafting disabled with a Danish error toast — not a silent no-op,
  since this is a feature the owner actively invokes, unlike Pusher's
  passive background push).

- [ ] **Step 3: Write the failing test for `findSimilarLineItems`**

```typescript
test("finds past line items in the same organization matching the description", async () => {
  await createQuote(ownerSession, { ...baseInput, lineItems: [
    { ...baseLineItem, description: "Gulvbrædder, eg" },
  ] });
  const matches = await findSimilarLineItems(organizationId, "gulvbrædder");
  expect(matches.some((m) => m.description === "Gulvbrædder, eg")).toBe(true);
});

test("never returns another organization's line items", async () => {
  // seed a line item under a different organizationId with a matching description
  const matches = await findSimilarLineItems(organizationId, "gulvbrædder");
  expect(matches.every((m) => m.organizationId === organizationId)).toBe(true);
});
```

- [ ] **Step 4: Run, confirm fail**

- [ ] **Step 5: Implement `findSimilarLineItems`**

```typescript
export async function findSimilarLineItems(
  organizationId: number,
  jobDescription: string,
  limit = 10
): Promise<QuoteLineItem[]> {
  const terms = jobDescription.toLowerCase().split(/\s+/).filter((t) => t.length > 2);
  if (terms.length === 0) return [];
  return db
    .select()
    .from(quoteLineItems)
    .where(
      and(
        eq(quoteLineItems.organizationId, organizationId),
        or(...terms.map((t) => ilike(quoteLineItems.description, `%${t}%`)))
      )
    )
    .limit(limit);
}
```

- [ ] **Step 6: Run, confirm pass**

- [ ] **Step 7: Write the failing tests for `draftQuoteLineItems`**

```typescript
test("throws QuoteDraftError when ANTHROPIC_API_KEY is unset", async () => {
  vi.stubEnv("ANTHROPIC_API_KEY", "");
  await expect(draftQuoteLineItems(organizationId, "Nyt badeværelse")).rejects.toThrow(QuoteDraftError);
});

test("returns needsPricing: true, zero-priced lines when there is no matching history", async () => {
  vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
  // mock the Anthropic client's messages.create to return a structured
  // response proposing one line item for an org with zero prior quotes
  const lines = await draftQuoteLineItems(newOrgWithNoHistory.id, "Nyt badeværelse");
  expect(lines[0].needsPricing).toBe(true);
  expect(lines[0].costPricePerUnit).toBe(0);
  expect(lines[0].sellPricePerUnit).toBe(0);
});

test("retries once on a response that fails schema validation, then throws QuoteDraftError", async () => {
  vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
  // mock messages.create to return invalid JSON twice
  await expect(draftQuoteLineItems(organizationId, "Nyt badeværelse")).rejects.toThrow(QuoteDraftError);
  // assert the mock was called exactly twice (one retry, per Global Constraints)
});
```

- [ ] **Step 8: Run, confirm fail**

- [ ] **Step 9: Implement `draftQuoteLineItems`**

Build the Anthropic client lazily inside the function (not at module
load) so `isAiDraftingConfigured()`'s check and test env-stubbing both
work without import-time side effects. Call `findSimilarLineItems`
first; include its results (description/category/cost/sell price) as
grounding examples in the prompt; request a structured JSON array back
(one object per field in the Interfaces block's return type); validate
with a zod schema; on validation failure, retry the request exactly
once with the same prompt; on a second failure, throw
`new QuoteDraftError("Tilbuddet kunne ikke genereres automatisk — prøv igen eller udfyld linjerne manuelt")`.
For any model-proposed line whose description has no reasonable overlap
with the grounding examples (i.e. `findSimilarLineItems` returned zero
rows at all for this job description), force `needsPricing: true,
costPricePerUnit: 0, sellPricePerUnit: 0` on every returned line
regardless of what the model proposed — this is the Global Constraint's
anti-hallucination guarantee enforced in code, not left to the prompt
alone.

- [ ] **Step 10: Run, confirm pass**

- [ ] **Step 11: Commit**

```bash
git add package.json package-lock.json .env.example lib/ai/quote-draft.ts lib/ai/quote-draft.test.ts
git commit -m "feat: add AI quote-line-item drafting backend"
```

---

### Task 6: AI drafting UI

**Files:**
- Create: `app/(owner)/tilbud/ai-draft-actions.ts` (server action)
- Modify: `components/quotes/quote-editor.tsx`
- Test: `app/(owner)/tilbud/ai-draft-actions.test.ts`,
  `components/quotes/quote-editor.test.tsx`

**Interfaces:**
- Consumes: `draftQuoteLineItems`, `isAiDraftingConfigured`, `QuoteDraftError`
  (Task 5); `groupLineItemsBySection` (Task 3, for rendering the result).
- Produces: a server action
  `draftQuoteLineItemsAction(jobDescription: string): Promise<{ ok: true; lineItems: ... } | { ok: false; error: string }>`
  (owner-only via `requireOwnerSession()`, same pattern as every other
  action in `app/(owner)/tilbud/actions.ts`) — never throws across the
  server/client boundary, matching this codebase's existing action
  convention of returning a discriminated result.

- [ ] **Step 1: Write the failing test for the server action**

```typescript
test("returns ok:false with a Danish message when AI drafting is unconfigured", async () => {
  vi.stubEnv("ANTHROPIC_API_KEY", "");
  const result = await draftQuoteLineItemsAction("Nyt badeværelse");
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.error).toMatch(/ikke konfigureret|kunne ikke/i);
});

test("returns ok:true with the drafted line items on success", async () => {
  // mock draftQuoteLineItems to resolve with one line item
  const result = await draftQuoteLineItemsAction("Nyt badeværelse");
  expect(result.ok).toBe(true);
});
```

- [ ] **Step 2: Run, confirm fail**

- [ ] **Step 3: Implement the server action**

- [ ] **Step 4: Run, confirm pass**

- [ ] **Step 5: Write the failing test for the quote-editor UI**

In `quote-editor.test.tsx`: a "Generér med AI" button is visible only
when `isAiDraftingConfigured()` (passed down as a prop from the owning
server component, same pattern the existing codebase uses for other
server-read feature flags — check `app/(owner)/tilbud/ny/page.tsx` for
how it already assembles props for `quote-editor.tsx` and follow that);
clicking it opens a dialog with a free-text textarea; submitting calls
`draftQuoteLineItemsAction` and, on `ok: true`, appends the returned
line items to the editor's current list (grouped by `sectionName` via
`groupLineItemsBySection`, with a visible "pris mangler" badge on every
line where `needsPricing` is true); on `ok: false`, shows the returned
error as a Danish toast and leaves the existing line items completely
unchanged.

- [ ] **Step 6: Run, confirm fail**

- [ ] **Step 7: Implement the dialog and wiring in `quote-editor.tsx`**

- [ ] **Step 8: Run, confirm pass**

- [ ] **Step 9: Run the full suite**

```bash
npm test
```

- [ ] **Step 10: Commit**

```bash
git add app/\(owner\)/tilbud/ai-draft-actions.ts app/\(owner\)/tilbud/ai-draft-actions.test.ts components/quotes/quote-editor.tsx components/quotes/quote-editor.test.tsx
git commit -m "feat: add AI quote-drafting UI to the quote editor"
```
