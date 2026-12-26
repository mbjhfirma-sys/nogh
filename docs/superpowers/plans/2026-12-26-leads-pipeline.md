# Leads / Pre-Sale Pipeline Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enrich the existing `customerInquiries` system with pipeline
fields (win probability, expected value, priority, expected close
date), a `quoted` stage, the ability to link a customer after creation,
real one-click lead→quote conversion, bulk CSV import, and an
embeddable public contact-form endpoint.

**Architecture:** Additive columns on `customerInquiries` and
`organizations`; new functions in `lib/data/customer-inquiries.ts` and
`lib/data/settings.ts` following each file's own existing patterns
exactly (owner-only via `requireOwner`, org-scoped); one new genuinely
public, session-less API route for the embeddable form, modeled on
`app/tilbud-svar/[token]`'s existing token-based public-write
conventions; a new in-memory per-IP rate limiter modeled on
`lib/login-rate-limit.ts`.

**Tech Stack:** Drizzle ORM / Postgres (Neon), Next.js 15 Server
Components + Server Actions + Route Handlers, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-26-leads-pipeline-design.md`

## Global Constraints

- Every new column is additive with a safe default/nullable, and every
  existing inquiry/organization keeps working unchanged: the new
  `"quoted"` status value is never assigned automatically to an
  existing row, `organizations.publicFormKey` stays `null` until the
  owner opens the embed panel.
- Every new `lib/data/customer-inquiries.ts` function uses that file's
  own local `requireOwner(session)` (`:6-10`, duplicated not imported —
  keep following that file's existing convention) and is organization-
  scoped the same way every function already there is.
- The public inquiry-creation route never reveals whether a
  `publicFormKey` was valid, whether the request was rate-limited, or
  whether the honeypot field was tripped — every one of those cases
  returns the exact same `{ ok: true }` body with the same status code.
- `convertInquiryToQuote` must throw a specific, user-facing Danish
  error when the inquiry has no linked customer — never silently
  auto-create one (see the design doc's rejected approach: `customers.type`
  has no safe default to guess).
- `createQuote` (`lib/data/quotes.ts`) is called, not re-implemented —
  conversion produces a real draft quote through the existing function,
  with an empty `lineItems` array.
- All UI copy in Danish; code/comments/identifiers in English.
- Before running `npm run db:migrate` (DB-mutating), print and confirm
  the exact `DATABASE_URL` host first — must be nogh-platform's own dev
  DB (`ep-summer-credit-bol7ki8h-pooler`), never Normann & Hansen's.

## Review Focus

- An inquiry whose `status` is already `"converted"`: calling
  `convertInquiryToQuote` on it again must throw, never create a second
  quote or overwrite the first `convertedQuoteId` (Task 2's test).
- `getOverdueFollowUps`'s `notInArray(status, ["closed", "converted"])`
  (`lib/data/customer-inquiries.ts:109`) must still correctly flag an
  overdue `"quoted"` inquiry — the new status must NOT be silently
  excluded from follow-up reminders the way `"converted"`/`"closed"`
  already are (Task 1's test).
- The public inquiry endpoint hit with an unknown `publicFormKey`, a
  filled honeypot, and a rate-limited IP must all return byte-identical
  response bodies/status codes to a real, accepted submission that
  actually wrote a row (Task 5's test) — any observable difference is a
  probing surface.
- A bulk-import CSV with one malformed row among several valid ones:
  every valid row must still be created, the malformed row reported by
  number with a specific reason, and no partially-written inquiry left
  behind for the bad row (Task 4's test).
- Linking a customer from a *different* organization to an inquiry (a
  caller-supplied `customerId` that doesn't belong to the inquiry's own
  org) must throw the same way `requireCustomerInOrganization` already
  guards every other cross-org customer reference in this codebase
  (Task 2's test).

---

### Task 1: Schema additions, pipeline fields, and the `quoted` status

**Files:**
- Modify: `db/schema.ts` (`customerInquiryStatusEnum`, `customerInquiries`,
  `organizations`)
- Modify: `lib/data/customer-inquiries.ts` (`CustomerInquiry` type,
  `createInquiry`, new `updateInquiryDetails`)
- Test: `lib/data/customer-inquiries.test.ts`

**Interfaces:**
- Produces: `customerInquiryStatusEnum` gains `"quoted"` (4 → 5 values).
  `customerInquiries.winProbabilityPercent: integer, nullable`,
  `.expectedValueDkk: real, nullable`,
  `.priority: pgEnum("inquiry_priority", ["low", "medium", "high"]), nullable`,
  `.expectedCloseDate: date, nullable`,
  `.convertedQuoteId: integer, nullable, references quotes.id`.
  `organizations.publicFormKey: text, unique, nullable`.
  `CustomerInquiry["status"]` gains `"quoted"`.
  `updateInquiryDetails(session: AppSession, inquiryId: number, data: { winProbabilityPercent?: number | null; expectedValueDkk?: number | null; priority?: "low" | "medium" | "high" | null; expectedCloseDate?: string | null }): Promise<CustomerInquiry>`.
  `createInquiry`'s `data` parameter gains the same four optional fields.
- Consumes: nothing new.

- [ ] **Step 1: Write the failing tests**

```typescript
test("createInquiry accepts the new pipeline fields", async () => {
  const inquiry = await createInquiry(ownerSession, {
    subject: "Nyt tag",
    winProbabilityPercent: 60,
    expectedValueDkk: 85000,
    priority: "high",
    expectedCloseDate: "2027-03-01",
  });
  expect(inquiry.winProbabilityPercent).toBe(60);
  expect(inquiry.expectedValueDkk).toBe(85000);
  expect(inquiry.priority).toBe("high");
  expect(inquiry.expectedCloseDate).toBe("2027-03-01");
});

test("updateInquiryDetails updates only the pipeline fields, leaving status untouched", async () => {
  const inquiry = await createInquiry(ownerSession, { subject: "Nyt tag" });
  const updated = await updateInquiryDetails(ownerSession, inquiry.id, { priority: "medium" });
  expect(updated.priority).toBe("medium");
  expect(updated.status).toBe("new");
});

test("an inquiry can be set to the new quoted status", async () => {
  const inquiry = await createInquiry(ownerSession, { subject: "Nyt tag" });
  const updated = await updateInquiryStatus(ownerSession, inquiry.id, "quoted");
  expect(updated.status).toBe("quoted");
});

test("getOverdueFollowUps still flags an overdue quoted inquiry", async () => {
  const inquiry = await createInquiry(ownerSession, {
    subject: "Nyt tag",
    followUpAt: new Date(Date.now() - 86400000),
  });
  await updateInquiryStatus(ownerSession, inquiry.id, "quoted", { followUpAt: new Date(Date.now() - 86400000) });
  const overdue = await getOverdueFollowUps(ownerSession);
  expect(overdue.some((i) => i.id === inquiry.id)).toBe(true);
});
```

- [ ] **Step 2: Run the tests, confirm they fail**

- [ ] **Step 3: Add `"quoted"` to `customerInquiryStatusEnum`** (`db/schema.ts:30`)
  and the five new columns (four on `customerInquiries`, one on
  `organizations`) exactly as typed in Interfaces above, plus the new
  `inquiryPriorityEnum`.

- [ ] **Step 4: Generate and apply the migration**

```bash
npm run db:generate
```
Confirm the printed `DATABASE_URL` host is nogh-platform's own
(`ep-summer-credit-bol7ki8h-pooler`), then:
```bash
npm run db:migrate
```

- [ ] **Step 5: Update `CustomerInquiry`'s `status` union** (`lib/data/customer-inquiries.ts:36`)
  to include `"quoted"`, and `updateInquiryStatus`'s `status` parameter
  type (`:87`) the same way.

- [ ] **Step 6: Extend `createInquiry`'s `data` parameter and insert**
  (`:50-81`) with the four optional pipeline fields, following the same
  `data.field ?? undefined`-style pass-through already used there for
  `contactName`/`contactEmail`/etc.

- [ ] **Step 7: Implement `updateInquiryDetails`**, same shape as
  `updateInquiryStatus` (`:84-98`) but setting only the four pipeline
  fields (never touching `status`).

- [ ] **Step 8: Run the tests, confirm they pass**

```bash
npx dotenv -e .env.local -- npx vitest run lib/data/customer-inquiries.test.ts
```

- [ ] **Step 9: Commit**

```bash
git add db/schema.ts lib/data/customer-inquiries.ts lib/data/customer-inquiries.test.ts drizzle/
git commit -m "feat: add lead pipeline fields and a quoted inquiry status"
```

---

### Task 2: Link a customer, and real one-click conversion to a quote

**Files:**
- Modify: `lib/data/customer-inquiries.ts` (`linkInquiryToCustomer`,
  `convertInquiryToQuote`)
- Test: `lib/data/customer-inquiries.test.ts`

**Interfaces:**
- Consumes: `createQuote` (`lib/data/quotes.ts:130`, `CreateQuoteInput`
  at `:73-86`); `createCustomerNote(session, customerId, body)`
  (`lib/data/customer-notes.ts:46-54` — call this existing function,
  never insert into `customerNotes` directly); `listCustomerNotes`
  (same file, `:27-44` — this is the exact name the Step 1 test below
  uses); `customerInquiries.convertedQuoteId` (Task 1).
- Produces:
  `linkInquiryToCustomer(session: AppSession, inquiryId: number, customerId: number): Promise<CustomerInquiry>`;
  `convertInquiryToQuote(session: AppSession, inquiryId: number): Promise<{ quoteId: number }>`.
  A new exported constant `INQUIRY_NO_CUSTOMER = "Henvendelsen skal kobles til en kunde først"`
  and `INQUIRY_ALREADY_CONVERTED = "Henvendelsen er allerede konverteret"`,
  matching this codebase's existing convention of exported, reusable
  error-message constants (see `lib/data/quotes.ts`'s
  `QUOTE_RESPONSE_INVALID`, `QUOTE_NOT_DRAFT`, etc.).

- [ ] **Step 1: Write the failing tests**

```typescript
test("linkInquiryToCustomer attaches an existing customer", async () => {
  const inquiry = await createInquiry(ownerSession, { subject: "Nyt tag" });
  const updated = await linkInquiryToCustomer(ownerSession, inquiry.id, customer.id);
  expect(updated.customerId).toBe(customer.id);
});

test("linkInquiryToCustomer rejects a customer from another organization", async () => {
  const inquiry = await createInquiry(ownerSession, { subject: "Nyt tag" });
  await expect(linkInquiryToCustomer(ownerSession, inquiry.id, otherOrgCustomer.id)).rejects.toThrow();
});

test("convertInquiryToQuote throws when no customer is linked", async () => {
  const inquiry = await createInquiry(ownerSession, { subject: "Nyt tag" });
  await expect(convertInquiryToQuote(ownerSession, inquiry.id)).rejects.toThrow(INQUIRY_NO_CUSTOMER);
});

test("convertInquiryToQuote creates a draft quote, a customer note, and marks the inquiry converted", async () => {
  const inquiry = await createInquiry(ownerSession, {
    subject: "Nyt tag",
    description: "Kunden vil have et nyt tegltag inden efteråret",
  });
  await linkInquiryToCustomer(ownerSession, inquiry.id, customer.id);
  const { quoteId } = await convertInquiryToQuote(ownerSession, inquiry.id);

  const quote = await getQuoteDetail(ownerSession, quoteId);
  expect(quote.customerId).toBe(customer.id);
  expect(quote.title).toBe("Nyt tag");
  expect(quote.status).toBe("draft");

  const updatedInquiry = (await listInquiries(ownerSession)).find((i) => i.id === inquiry.id)!;
  expect(updatedInquiry.status).toBe("converted");
  expect(updatedInquiry.convertedQuoteId).toBe(quoteId);

  const notes = await listCustomerNotes(ownerSession, customer.id);
  expect(notes.some((n) => n.body === "Kunden vil have et nyt tegltag inden efteråret")).toBe(true);
});

test("convertInquiryToQuote on an already-converted inquiry throws", async () => {
  const inquiry = await createInquiry(ownerSession, { subject: "Nyt tag" });
  await linkInquiryToCustomer(ownerSession, inquiry.id, customer.id);
  await convertInquiryToQuote(ownerSession, inquiry.id);
  await expect(convertInquiryToQuote(ownerSession, inquiry.id)).rejects.toThrow(INQUIRY_ALREADY_CONVERTED);
});
```

- [ ] **Step 2: Run the tests, confirm they fail**

- [ ] **Step 3: Implement `linkInquiryToCustomer`**, reusing this file's
  own local `requireCustomerInOrganization` (`:18-25`) to validate the
  customer, then updating `customerInquiries.customerId`.

- [ ] **Step 4: Implement `convertInquiryToQuote`**

Load the inquiry (org-scoped); throw `INQUIRY_ALREADY_CONVERTED` if
`status === "converted"`; throw `INQUIRY_NO_CUSTOMER` if `customerId`
is null. If `description` is non-empty, call
`createCustomerNote(session, inquiry.customerId, inquiry.description)`.
Call
`createQuote(session, { customerId: inquiry.customerId, title: inquiry.subject, lineItems: [] })`.
Update the inquiry: `status: "converted"`, `convertedQuoteId: <new quote's id>`.
Return `{ quoteId: <new quote's id> }`.

- [ ] **Step 5: Run the tests, confirm they pass**

```bash
npx dotenv -e .env.local -- npx vitest run lib/data/customer-inquiries.test.ts
```

- [ ] **Step 6: Commit**

```bash
git add lib/data/customer-inquiries.ts lib/data/customer-inquiries.test.ts
git commit -m "feat: link a customer to an inquiry and convert it to a quote"
```

---

### Task 3: Henvendelser UI — pipeline fields, quoted stage, convert-to-quote

**Files:**
- Modify: `app/(owner)/henvendelser/actions.ts`,
  `app/(owner)/henvendelser/validation.ts`
- Modify: `components/inquiries/inquiry-list.tsx`,
  `components/inquiries/new-inquiry-dialog.tsx`
- Test: `app/(owner)/henvendelser/actions.test.ts`,
  `components/inquiries/inquiry-list.test.tsx`

**Interfaces:**
- Consumes: `updateInquiryDetails`, `linkInquiryToCustomer`,
  `convertInquiryToQuote` (Task 2); `"quoted"` status (Task 1).
- Produces: `updateInquiryDetailsAction`, `linkInquiryToCustomerAction`,
  `convertInquiryToQuoteAction` in `actions.ts`, each following the
  existing `{ error?: string }` / router-friendly-result convention
  already used by every other action in that file.

- [ ] **Step 1: Write the failing tests for the three new actions**

In `actions.test.ts` (follow the existing file's mocking conventions
for `requireOwnerSession`/`revalidatePath`/`notifyChange`):

```typescript
test("convertInquiryToQuoteAction returns the new quote id on success", async () => {
  const result = await convertInquiryToQuoteAction(inquiryId);
  expect(result.quoteId).toBeDefined();
});

test("convertInquiryToQuoteAction returns an error when no customer is linked", async () => {
  const result = await convertInquiryToQuoteAction(unlinkedInquiryId);
  expect(result.error).toBeDefined();
  expect(result.quoteId).toBeUndefined();
});
```

- [ ] **Step 2: Run, confirm fail**

- [ ] **Step 3: Implement the three actions**, same
  `requireOwnerSession()` → try/call/catch → `revalidatePath("/henvendelser")`
  + `notifyChange()` shape as `updateInquiryStatusAction` (`:47-62`).
  `convertInquiryToQuoteAction` additionally `revalidatePath("/tilbud")`
  (a new quote now exists there too).

- [ ] **Step 4: Run, confirm pass**

- [ ] **Step 5: Write the failing UI tests**

In `inquiry-list.test.tsx`: an inquiry's card shows its priority badge
(when set) and expected close date (when set); an inquiry with
`customerId: null` shows a customer `<select>` (same markup pattern as
`quote-editor.tsx:223-231`) instead of a "Konvertér til tilbud" button;
once a customer is selected and linked, the button appears; clicking
"Konvertér til tilbud" on an already-linked inquiry calls
`convertInquiryToQuoteAction` and navigates to `/tilbud/{quoteId}` on
success, or shows the returned error as a toast on failure, leaving the
inquiry's own state unchanged. A new `"quoted"` filter chip appears in
`STATUS_ORDER` between "Kontaktet" and "Konverteret", and the existing
"Markér som konverteret" button is replaced by "Konvertér til tilbud".

- [ ] **Step 6: Run, confirm fail**

- [ ] **Step 7: Implement in `inquiry-list.tsx`**: add `"quoted"` to
  `STATUS_LABELS` ("Tilbud sendt"), `STATUS_ORDER`, and
  `STATUS_BADGE_VARIANT`; replace the "Markér som konverteret" button
  with the customer-picker-or-convert-button described above (use
  Next.js `useRouter().push` for the on-success navigation); add
  priority/expected-close-date display pulled from the new fields.

- [ ] **Step 8: Add the four optional pipeline fields to
  `new-inquiry-dialog.tsx` and `validation.ts`**'s `parseCreateInquiryInput`,
  same `Input`/`select` conventions already in that dialog.

- [ ] **Step 9: Run both test files, confirm pass**

```bash
npx dotenv -e .env.local -- npx vitest run app/\(owner\)/henvendelser/actions.test.ts components/inquiries/inquiry-list.test.tsx
```

- [ ] **Step 10: Commit**

```bash
git add app/\(owner\)/henvendelser components/inquiries
git commit -m "feat: add pipeline fields, quoted stage, and convert-to-quote to Henvendelser"
```

---

### Task 4: Bulk CSV import

**Files:**
- Create: `lib/data/customer-inquiries-import.ts`
- Modify: `app/(owner)/henvendelser/actions.ts`
- Create: `components/inquiries/import-inquiries-dialog.tsx`
- Test: `lib/data/customer-inquiries-import.test.ts`,
  `app/(owner)/henvendelser/actions.test.ts`

**Interfaces:**
- Consumes: `createInquiry` (`lib/data/customer-inquiries.ts`).
- Produces:
  `parseInquiryCsv(csvText: string): { subject: string; contactName?: string; contactEmail?: string; contactPhone?: string; description?: string }[]`
  (pure function, no DB access — easy to unit-test in isolation);
  `bulkImportInquiries(session: AppSession, rows: ReturnType<typeof parseInquiryCsv>): Promise<{ created: number; failures: { row: number; reason: string }[] }>`.

- [ ] **Step 1: Write the failing tests for `parseInquiryCsv`**

```typescript
test("parses a CSV with the expected headers", () => {
  const csv = "subject,contactName,contactEmail\nNyt tag,Jens Hansen,jens@example.dk";
  expect(parseInquiryCsv(csv)).toEqual([
    { subject: "Nyt tag", contactName: "Jens Hansen", contactEmail: "jens@example.dk" },
  ]);
});

test("a row missing the required subject column is still returned, for the caller to reject", () => {
  const csv = "subject,contactName\n,Jens Hansen";
  expect(parseInquiryCsv(csv)[0].subject).toBe("");
});
```

- [ ] **Step 2: Run, confirm fail**

- [ ] **Step 3: Implement `parseInquiryCsv`** using the existing `xlsx`
  dependency's CSV-reading capability (already used elsewhere in this
  codebase for spreadsheet parsing — check its existing import site for
  the exact API call) rather than a hand-rolled CSV splitter, mapping
  the fixed header set `subject,contactName,contactEmail,contactPhone,description`.

- [ ] **Step 4: Run, confirm pass**

- [ ] **Step 5: Write the failing tests for `bulkImportInquiries`**

```typescript
test("creates every valid row and reports the one invalid row by number", async () => {
  const rows = [
    { subject: "Nyt tag" },
    { subject: "" }, // invalid: subject is required
    { subject: "Ny carport" },
  ];
  const result = await bulkImportInquiries(ownerSession, rows);
  expect(result.created).toBe(2);
  expect(result.failures).toEqual([{ row: 2, reason: expect.any(String) }]);
});
```

- [ ] **Step 6: Run, confirm fail**

- [ ] **Step 7: Implement `bulkImportInquiries`**: iterate rows,
  `try { await createInquiry(session, row) } catch`, collecting
  per-row failures by 1-based row number rather than letting one bad
  row abort the whole batch.

- [ ] **Step 8: Run, confirm pass**

- [ ] **Step 9: Add an `importInquiriesAction(formData: FormData)`**
  to `actions.ts` (reads an uploaded file, calls `parseInquiryCsv` then
  `bulkImportInquiries`, returns `{ created, failures }`), and a new
  `ImportInquiriesDialog` component (file input + a result summary
  listing any failed rows by number/reason) wired next to
  `NewInquiryDialog` in `inquiry-list.tsx`. Write its test the same way
  as Task 3's UI tests (upload → shows "2 oprettet, 1 fejlede" style
  summary).

- [ ] **Step 10: Run the full set of new/changed test files, confirm pass**

- [ ] **Step 11: Commit**

```bash
git add lib/data/customer-inquiries-import.ts lib/data/customer-inquiries-import.test.ts app/\(owner\)/henvendelser components/inquiries
git commit -m "feat: add bulk CSV import for inquiries"
```

---

### Task 5: Public embeddable-form backend

**Files:**
- Modify: `lib/data/settings.ts` (`getPublicFormKey`, `regeneratePublicFormKey`)
- Create: `lib/public-inquiry-rate-limit.ts`
- Create: `app/api/public/inquiries/[formKey]/route.ts`
- Test: `lib/data/settings.test.ts`,
  `lib/public-inquiry-rate-limit.test.ts`,
  `app/api/public/inquiries/[formKey]/route.test.ts`

**Interfaces:**
- Consumes: `createInquiry` (owner-less call not possible — see Step 5
  below for how the route calls org-scoped creation without a session).
- Produces:
  `getPublicFormKey(session: AppSession): Promise<string | null>`;
  `regeneratePublicFormKey(session: AppSession): Promise<string>`
  (both `requireOwner`, same shape as `getWeeklyHoursTarget`/
  `updateWeeklyHoursTarget` at `lib/data/settings.ts:41-59`);
  `isRateLimited(ip: string): boolean` and `registerSubmission(ip: string): void`
  in the new rate-limit module, same two-function shape as
  `lib/login-rate-limit.ts`'s `isLockedOut`/`registerLoginFailure`.

- [ ] **Step 1: Write the failing tests for `getPublicFormKey`/`regeneratePublicFormKey`**

```typescript
test("getPublicFormKey returns null until a key is generated", async () => {
  expect(await getPublicFormKey(ownerSession)).toBeNull();
});

test("regeneratePublicFormKey creates a new key, and a second call replaces it", async () => {
  const first = await regeneratePublicFormKey(ownerSession);
  expect(await getPublicFormKey(ownerSession)).toBe(first);
  const second = await regeneratePublicFormKey(ownerSession);
  expect(second).not.toBe(first);
  expect(await getPublicFormKey(ownerSession)).toBe(second);
});
```

- [ ] **Step 2: Run, confirm fail**

- [ ] **Step 3: Implement both functions**, generating the key with
  `randomBytes(32).toString("base64url")` — the exact same call
  `sendQuote` already uses for `accessToken` (`lib/data/quotes.ts:605`).

- [ ] **Step 4: Run, confirm pass**

- [ ] **Step 5: Write the failing tests for the rate limiter**

```typescript
test("allows submissions under the threshold, then blocks", () => {
  for (let i = 0; i < 5; i++) {
    expect(isRateLimited("1.2.3.4")).toBe(false);
    registerSubmission("1.2.3.4");
  }
  expect(isRateLimited("1.2.3.4")).toBe(true);
});

test("tracks each IP independently", () => {
  for (let i = 0; i < 5; i++) registerSubmission("1.2.3.4");
  expect(isRateLimited("1.2.3.4")).toBe(true);
  expect(isRateLimited("5.6.7.8")).toBe(false);
});
```

- [ ] **Step 6: Run, confirm fail**

- [ ] **Step 7: Implement the rate limiter**, same in-memory
  `Map<string, {...}>` shape as `lib/login-rate-limit.ts` — pick a
  threshold/window suited to form spam rather than login attempts
  (e.g. 5 submissions per IP per 10 minutes; state the exact constants
  chosen in a comment, same style as that file's own `MAX_FAILURES`/
  `LOCKOUT_MS` comment).

- [ ] **Step 8: Run, confirm pass**

- [ ] **Step 9: Write the failing tests for the route handler**

```typescript
test("a valid submission creates an inquiry and returns ok:true", async () => {
  const req = new Request("http://localhost/api/public/inquiries/" + validKey, {
    method: "POST",
    body: JSON.stringify({ subject: "Nyt tag", website: "" }),
  });
  const res = await POST(req, { params: Promise.resolve({ formKey: validKey }) });
  expect(await res.json()).toEqual({ ok: true });
  const inquiries = await listInquiries(ownerSession);
  expect(inquiries.some((i) => i.subject === "Nyt tag")).toBe(true);
});

test("an unknown formKey returns the identical ok:true body, and creates nothing", async () => {
  const req = new Request("http://localhost/api/public/inquiries/not-a-real-key", {
    method: "POST",
    body: JSON.stringify({ subject: "Nyt tag" }),
  });
  const res = await POST(req, { params: Promise.resolve({ formKey: "not-a-real-key" }) });
  expect(await res.json()).toEqual({ ok: true });
  expect(res.status).toBe(200);
});

test("a filled honeypot field returns ok:true but creates nothing", async () => {
  const req = new Request("http://localhost/api/public/inquiries/" + validKey, {
    method: "POST",
    body: JSON.stringify({ subject: "Nyt tag", website: "http://spam.example" }),
  });
  await POST(req, { params: Promise.resolve({ formKey: validKey }) });
  const inquiries = await listInquiries(ownerSession);
  expect(inquiries.some((i) => i.subject === "Nyt tag")).toBe(false);
});

test("a rate-limited IP returns ok:true but creates nothing", async () => {
  // issue 5 prior requests from the same x-forwarded-for IP, then a 6th
  // and assert it matches the same ok:true shape with no new inquiry row
});
```

- [ ] **Step 10: Run, confirm fail**

- [ ] **Step 11: Implement the route handler**

Read the IP via `headers().get("x-forwarded-for") ?? "unknown"` (same
call as `app/tilbud-svar/[token]/actions.ts:15`). In order: rate-limit
check → honeypot check → formKey lookup (find the organization by
`publicFormKey`) → `createInquiry`-equivalent write. Every branch that
doesn't end in a real write still returns `{ ok: true }` at `200`, per
the Global Constraint — write the lookup/honeypot/rate-limit checks so
that no early-return path differs in status code or body shape from the
success path. On an unknown `formKey`, skip straight to the identical
response without calling the database at all for the write (no org to
scope it to), but still register the IP's rate-limit submission so an
attacker probing for valid keys is throttled the same as a real
submitter. Call `createInquiry`-equivalent logic directly against the
resolved `organizationId` (not through `createInquiry`, which takes an
`AppSession` this session-less route doesn't have — insert directly via
`db.insert(customerInquiries)` with that `organizationId`, mirroring
`createInquiry`'s own field list).

- [ ] **Step 12: Run, confirm pass**

- [ ] **Step 13: Commit**

```bash
git add lib/data/settings.ts lib/data/settings.test.ts lib/public-inquiry-rate-limit.ts lib/public-inquiry-rate-limit.test.ts app/api/public/inquiries
git commit -m "feat: add public embeddable contact-form endpoint"
```

---

### Task 6: Embeddable snippet and Indstillinger panel

**Files:**
- Create: `public/inquiry-widget.js`
- Modify: `app/(owner)/indstillinger/page.tsx`,
  `app/(owner)/indstillinger/actions.ts`
- Create: `components/settings/embed-form-panel.tsx`
- Test: `components/settings/embed-form-panel.test.tsx`

**Interfaces:**
- Consumes: `getPublicFormKey`, `regeneratePublicFormKey` (Task 5).
- Produces: `regeneratePublicFormKeyAction(): Promise<{ key: string } | { error: string }>`
  in `indstillinger/actions.ts`, same owner-only action shape as every
  other function there.

- [ ] **Step 1: Write the failing test for `EmbedFormPanel`**

In `embed-form-panel.test.tsx`: with no key yet, shows a "Generér
indlejringskode" button; after generating, shows the embed snippet text
containing the generated key, and a "Generér ny nøgle" button that,
when clicked, replaces the displayed key with a new one.

- [ ] **Step 2: Run, confirm fail**

- [ ] **Step 3: Implement `regeneratePublicFormKeyAction`** in
  `indstillinger/actions.ts`, and `EmbedFormPanel` in
  `components/settings/embed-form-panel.tsx`, rendering the snippet as:
  ```html
  <div id="simpledesk-inquiry-form"></div>
  <script src="{APP_URL}/inquiry-widget.js" data-key="{publicFormKey}"></script>
  ```
  (`APP_URL` from the same env var `sendQuote` already reads for its own
  customer-facing link, `lib/data/quotes.ts`'s `APP_URL` import).

- [ ] **Step 4: Run, confirm pass**

- [ ] **Step 5: Write `public/inquiry-widget.js`** (vanilla JS, no
  build step — this file is served as a static asset, not bundled):
  reads its own `<script>` tag's `data-key`, injects a minimal form
  (subject, name, email, phone, description, plus the hidden honeypot
  field named to match Task 5's route) into the `#simpledesk-inquiry-form`
  container, and on submit does a `fetch` `POST` to
  `/api/public/inquiries/{key}`, replacing the form with a Danish thank-
  you message on any `ok: true` response (which, per Task 5, is every
  response the route ever returns).

- [ ] **Step 6: Add `EmbedFormPanel` to `app/(owner)/indstillinger/page.tsx`**,
  loading the current key via `getPublicFormKey` server-side and passing
  it as the panel's initial prop.

- [ ] **Step 7: Run the full suite**

```bash
npm test
```

- [ ] **Step 8: Commit**

```bash
git add public/inquiry-widget.js app/\(owner\)/indstillinger components/settings
git commit -m "feat: add embeddable contact-form snippet and Indstillinger panel"
```
