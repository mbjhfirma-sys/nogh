# Customers (CRM) Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the customer/CRM half of the approved organizations+customers
spec: a full customer register (private/erhverv, CVR, multiple contacts and
addresses, discount terms, notes), a Henvendelser (inquiries) pipeline with
follow-up reminders, real outbound email/SMS sending logged to each
customer's communication history, a `projects` ↔ customer-address link
powering a digital ejendomskort, CVR lookup, and a fixed-column Excel
importer — all owner-only, fully organization-scoped, with Normann &
Hansen's live app and data untouched.

**Architecture:** Six new organization-scoped tables (`customers`,
`customer_contacts`, `customer_addresses`, `customer_notes`,
`customer_inquiries`, `customer_communications`) plus two new nullable FKs
on `projects` (`customerId`, `customerAddressId`). Every new `lib/data`
file uses this module's one authorization shape — a local `requireOwner`
plus a local `requireXInOrganization` check, each file's own copy rather
than a shared import, matching `projects.ts`/`schedule.ts`'s existing
precedent of duplicating this exact kind of helper per file instead of
exporting one. There is no carpenter-facing side at all, so the
owner-or-assigned-carpenter shape (`getProjectDetail`-style delegation)
never applies here. Email/SMS go through two new thin, missing-env-var-
guarded provider wrappers (`lib/email.ts` via Resend, `lib/sms.ts` via
GatewayAPI) that degrade silently on a missing key, exactly like
`lib/realtime.ts`'s Pusher client — but the layer directly above them
(`customer-communications.ts`) turns "provider not configured" into a
thrown, Danish, catchable error instead of a silent no-op, because a human
is actively waiting on that specific result, unlike a fire-and-forget
`notifyChange()` call nobody is blocked on.

Tasks 2–9 each depend only on Task 1's schema, not on each other, and can
run fully in parallel once Task 1 lands; each task's own Interfaces block
states its exact dependencies precisely so a parallel dispatch can be
sequenced correctly without re-deriving this from scratch.

**Tech Stack:** Next.js 15 / React 19 / TypeScript, Drizzle ORM + Neon
Postgres, Auth.js v5, Vitest, Resend (`resend` npm package, email),
GatewayAPI (`fetch`, SMS), the `xlsx` npm package (Excel import),
cvrapi.dk (CVR lookup).

**Spec:** `docs/superpowers/specs/2026-12-24-organizations-customers-foundation-design.md`

## Global Constraints

- Everything in this module — customers, contacts, addresses, notes,
  inquiries, communications, CVR lookup, Excel import, and their routes
  (`/kunder`, `/henvendelser`) — is **owner-only**. No carpenter route,
  component, or `lib/data` access exists for any of it. (Builder's call:
  the spec's "no new user roles" non-goal plus every comparable owner-only
  module in this codebase — `schedule.ts`, most of `tasks.ts` — make this
  the consistent default; not asked, decided and recorded here.)
- Every one of the six new tables gets its own `organizationId` column
  (denormalized) — none qualifies as a pure attachment table inheriting
  scope through a parent, since every one is independently listed on its
  own (a Henvendelser pipeline list, a communications log, a notes list),
  not just fetched one row at a time through a single already-authorized
  parent the way `messageAttachments` is.
- Follow this codebase's existing convention of a small, file-local,
  non-exported `requireXInOrganization`-style check duplicated per file
  (as `projects.ts` and `schedule.ts` already each do, rather than
  exporting one shared helper) — don't "clean this up" into a shared
  import; that would diverge from the established pattern.
- Real sending now, via Resend (email) and GatewayAPI (SMS) — both
  missing-env-var-guarded exactly like `lib/realtime.ts`'s Pusher client:
  absent key(s) → silent no-op/`null` return at the provider-wrapper
  layer, never a throw. `RESEND_API_KEY` + `RESEND_FROM_EMAIL` (email) and
  `GATEWAYAPI_API_TOKEN` (SMS) are the only two things standing between
  "built" and "live sending" — creating the actual Resend/GatewayAPI
  accounts and obtaining real keys is the owner's own later step, never
  attempted by any task in this plan.
- One layer above the provider wrappers, `customer-communications.ts`'s
  `sendEmailToCustomer`/`sendSmsToCustomer` throw a Danish, catchable
  error when the wrapper returns `null` (not configured) — unlike the
  silent degrade below them, a human owner is actively waiting on this
  specific result, so a fake-success row must never be written.
- All user-facing copy is Danish; code, comments and identifiers stay
  English (`CLAUDE.md`).
- Never touch `/Users/magnus1970/Nogh` (Normann & Hansen's live repo, app,
  or database) in any way — all work happens in
  `/Users/magnus1970/nogh-platform` and its own Neon database.
- Never regress an existing `lib/data` function's current authorization
  check.
- Enum columns store English values (matching every existing enum in
  `db/schema.ts` — `role`, `project_status`, `task_status`, etc. — none of
  which is Danish-valued); Danish labels are applied only at the UI layer.

## Review Focus

- **Sending with no provider configured must fail loudly to the human
  who clicked send, not silently succeed.** `sendEmailToCustomer`/
  `sendSmsToCustomer` must throw (and write no row) when
  `RESEND_API_KEY`/`RESEND_FROM_EMAIL`/`GATEWAYAPI_API_TOKEN` are unset —
  the opposite of `lib/realtime.ts`'s fire-and-forget silence, because
  here a person is waiting on the result. Task 7's own tests must prove
  this explicitly, not just rely on Task 6's wrapper-level guard tests.
- **An inquiry with no linked customer yet must stay fully usable.**
  `customer_communications.customerId` is `NOT NULL` (a communication
  always belongs to a real customer), so "send a follow-up" on a
  customerId-less inquiry cannot write a `customer_communications` row —
  Task 13 must call `lib/email.ts`/`lib/sms.ts` directly in that case and
  advance the inquiry's own `status`, never silently drop the send or
  crash for lack of a customer to attach it to.
- **One malformed Excel row must not corrupt or block the rows around
  it.** Task 12's importer must report exactly which row and why, create
  no partial customer for that row, and still process every other row.
- **An inbound provider webhook carries no session at all.** Task 8's
  route handlers match a `customer_communications` row solely by the
  provider's own opaque `providerMessageId` — never by trusting an
  `organizationId` the payload itself could claim — and a payload naming
  an id that matches nothing must update nothing and still return a clean
  2xx, not throw or 404 (providers retry on error responses).
- **A caller-supplied `customerId`/`customerAddressId` on a project write
  must belong to the same organization as the project itself.** This is
  the exact bug class `70c04df` already found and fixed once in this repo
  (`ensureProjectAssignment`/`assignEmployeeToProject` trusting a foreign
  `userId`) — Task 5 must add the same validate-before-write guard here,
  with its own test proving both the rejection and that no row is left
  behind.

---

### Task 1: Schema — six new tables + `projects.customerId`/`customerAddressId` + migration

**Files:**
- Modify: `db/schema.ts`
- Create: a new Drizzle migration under `drizzle/` (via `npm run db:generate`)
- Test: `db/schema-customers.test.ts` (new)

**Interfaces:**
- Produces:
  - `customerTypeEnum`: `pgEnum("customer_type", ["private", "business"])`
  - `customerInquiryStatusEnum`: `pgEnum("customer_inquiry_status", ["new", "contacted", "converted", "closed"])`
  - `communicationChannelEnum`: `pgEnum("communication_channel", ["email", "sms", "manual"])`
  - `communicationStatusEnum`: `pgEnum("communication_status", ["sent", "delivered", "bounced", "failed", "logged"])`
  - `customers`: `id, organizationId (notNull, FK organizations.id), type (customerTypeEnum, notNull), name (text, notNull), cvr (text, nullable), email (text, nullable), phone (text, nullable), discountPercent (real, nullable), discountNote (text, nullable), createdAt (notNull, defaultNow)`
  - `customerContacts` (table `"customer_contacts"`): `id, organizationId (notNull, FK organizations.id), customerId (integer, notNull, FK customers.id), name (text, notNull), title (text, nullable), email (text, nullable), phone (text, nullable), isPrimary (boolean, notNull, default false), createdAt (notNull, defaultNow)`
  - `customerAddresses` (table `"customer_addresses"`): `id, organizationId (notNull, FK organizations.id), customerId (integer, notNull, FK customers.id), label (text, nullable), address (text, notNull), isBilling (boolean, notNull, default false), ean (text, nullable), createdAt (notNull, defaultNow)`
  - `customerNotes` (table `"customer_notes"`): `id, organizationId (notNull, FK organizations.id), customerId (integer, notNull, FK customers.id), userId (integer, notNull, FK users.id), body (text, notNull), createdAt (notNull, defaultNow)` — column names mirror `projectNotes` exactly (`userId`, not `authorUserId`), same shape, same convention.
  - `customerInquiries` (table `"customer_inquiries"`): `id, organizationId (notNull, FK organizations.id), customerId (integer, nullable, FK customers.id), contactName (text, nullable), contactEmail (text, nullable), contactPhone (text, nullable), subject (text, notNull), description (text, nullable), status (customerInquiryStatusEnum, notNull, default "new"), followUpAt (timestamp, nullable), createdAt (notNull, defaultNow)`
  - `customerCommunications` (table `"customer_communications"`): `id, organizationId (notNull, FK organizations.id), customerId (integer, notNull, FK customers.id), channel (communicationChannelEnum, notNull), subject (text, nullable), body (text, notNull), sentByUserId (integer, notNull, FK users.id), providerMessageId (text, nullable), status (communicationStatusEnum, notNull, default "logged"), createdAt (notNull, defaultNow)`
  - `projects` gains: `customerId: integer("customer_id").references(() => customers.id)` (nullable), `customerAddressId: integer("customer_address_id").references(() => customerAddresses.id)` (nullable) — added to the existing `projects` table definition.

- [ ] **Step 1: Write the failing test**

```ts
// db/schema-customers.test.ts
import { describe, it, expect, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "./index";
import { customers, customerContacts, organizations } from "./schema";

describe("customers schema", () => {
  const cleanupCustomerIds: number[] = [];

  afterEach(async () => {
    while (cleanupCustomerIds.length) {
      await db.delete(customers).where(eq(customers.id, cleanupCustomerIds.pop()!));
    }
  });

  it("creates a customer scoped to an organization", async () => {
    const [org] = await db.select().from(organizations).limit(1);
    const [customer] = await db
      .insert(customers)
      .values({ organizationId: org.id, type: "business", name: "Test A/S" })
      .returning();
    cleanupCustomerIds.push(customer.id);
    expect(customer.type).toBe("business");
    expect(customer.discountPercent).toBeNull();
  });

  it("refuses a customer_contacts row whose customerId doesn't exist", async () => {
    const [org] = await db.select().from(organizations).limit(1);
    await expect(
      db.insert(customerContacts).values({ organizationId: org.id, customerId: 999999999, name: "Ghost" })
    ).rejects.toThrow();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx dotenv -e .env.local -- npx vitest run db/schema-customers.test.ts`
Expected: FAIL — `customers`/`customerContacts` don't exist in `./schema` yet (import/column error).

- [ ] **Step 3: Implement the schema change and migration**

Add the four enums and six tables to `db/schema.ts` exactly as specified
above, and the two new nullable columns to the existing `projects` table.
No new imports are needed — `pgTable, serial, text, timestamp, integer,
real, boolean, pgEnum` are already imported at the top of the file.

Run `npm run db:generate`. Unlike the organizations migration, no
hand-editing should be necessary here: every new table starts empty and
`projects`' two new columns are nullable, so there is no backfill to
script — accept the generated SQL as-is after reading it once.

Run `npm run db:migrate` — first print `DATABASE_URL`'s host and confirm
it is this worktree's own nogh-platform dev host (`ep-summer-credit-...`),
not Normann & Hansen's production host, before running it.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx dotenv -e .env.local -- npx vitest run db/schema-customers.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add db/schema.ts drizzle/ db/schema-customers.test.ts
git commit -m "feat: add customers, contacts, addresses, notes, inquiries and communications tables"
```

---

### Task 2: `lib/data/customers.ts` — customers, contacts, addresses

**Files:**
- Create: `lib/data/customers.ts`
- Modify: `db/test-helpers.ts` (add `createTestCustomer`, `deleteTestCustomer`)
- Test: `lib/data/customers.test.ts` (new)

**Interfaces:**
- Consumes: Task 1's tables; `AppSession` (`lib/data/session.ts`, existing).
- Produces:

```ts
export type Customer = {
  id: number; organizationId: number; type: "private" | "business"; name: string;
  cvr: string | null; email: string | null; phone: string | null;
  discountPercent: number | null; discountNote: string | null; createdAt: Date;
};
export type CustomerContact = {
  id: number; customerId: number; name: string; title: string | null;
  email: string | null; phone: string | null; isPrimary: boolean; createdAt: Date;
};
export type CustomerAddress = {
  id: number; customerId: number; label: string | null; address: string;
  isBilling: boolean; ean: string | null; createdAt: Date;
};
export type CustomerDetail = Customer & {
  contacts: CustomerContact[];
  addresses: CustomerAddress[];
  projects: { id: number; name: string; address: string; status: string }[];
};

export async function listCustomers(session: AppSession): Promise<Customer[]>
export async function createCustomer(session: AppSession, data: {
  type: "private" | "business"; name: string; cvr?: string; email?: string;
  phone?: string; discountPercent?: number; discountNote?: string;
}): Promise<Customer>
export async function updateCustomer(session: AppSession, customerId: number, data: Partial<{
  type: "private" | "business"; name: string; cvr: string; email: string;
  phone: string; discountPercent: number; discountNote: string;
}>): Promise<Customer>
export async function getCustomerDetail(session: AppSession, customerId: number): Promise<CustomerDetail>
export async function createCustomerContact(session: AppSession, customerId: number, data: {
  name: string; title?: string; email?: string; phone?: string; isPrimary?: boolean;
}): Promise<CustomerContact>
export async function updateCustomerContact(session: AppSession, contactId: number, data: Partial<{
  name: string; title: string; email: string; phone: string; isPrimary: boolean;
}>): Promise<CustomerContact>
export async function createCustomerAddress(session: AppSession, customerId: number, data: {
  label?: string; address: string; isBilling?: boolean; ean?: string;
}): Promise<CustomerAddress>
export async function updateCustomerAddress(session: AppSession, addressId: number, data: Partial<{
  label: string; address: string; isBilling: boolean; ean: string;
}>): Promise<CustomerAddress>
export async function listAddressesForCustomer(session: AppSession, customerId: number): Promise<CustomerAddress[]>
```

Every function starts with a local `requireOwner(session)` (same three-line
helper already duplicated in `projects.ts`/`schedule.ts`). `createCustomer`
requires `data.name.trim()` non-empty, throwing `"Navn er påkrævet"`
(Danish — a real user-facing validation, same category as
`createProject`'s `"Adresse er påkrævet"`) if not; every other "not
found"/cross-org throw in this file is English (`"Customer not found"`,
`"Not authorized"`), matching `requireProjectInOrganization`'s own split
between user-facing Danish validation and infra-facing English checks.

`createCustomerContact`/`createCustomerAddress` each call a local,
non-exported `requireCustomerInOrganization(customerId, organizationId)`
(same shape as `projects.ts`'s `requireProjectInOrganization` — a
`select` + `if (!row) throw new Error("Customer not found")`) before
inserting, so a foreign `customerId` is rejected before any row is
written. `updateCustomerContact`/`updateCustomerAddress` filter their
`UPDATE` by `and(eq(id, …), eq(organizationId, session.user.organizationId))`
directly (both tables carry their own `organizationId` column, so no join
is needed), matching `updateProjectStatus`'s exact filter shape.

`getCustomerDetail` fetches the customer row (org-filtered, `limit(1)`,
throw `"Customer not found"` if missing), then `Promise.all`s: contacts
(`customerContacts` filtered by `customerId` + `organizationId`),
addresses (same), and a `projects` row list filtered by
`eq(projects.customerId, customerId)` (selecting only `id, name, address,
status` — this file imports `projects` directly, the same way
`lib/data/notes.ts` already imports `users` directly rather than going
through `users.ts`).

In `db/test-helpers.ts`, add (same shape/pattern as the existing
`createTestUser`/`createTestProject`, reusing their private
`getDefaultOrganizationId()`):

```ts
export async function createTestCustomer(
  overrides: Partial<{ type: "private" | "business"; name: string; organizationId: number }> = {}
)
export async function deleteTestCustomer(id: number)
```

- [ ] **Step 1: Write the failing test**

```ts
// lib/data/customers.test.ts — one representative case; write the full
// CRUD-happy-path set plus this organization-boundary case:
it("never returns another organization's customer from getCustomerDetail", async () => {
  const ownerA = await createTestUser({ role: "owner" });
  const customerB = await createTestCustomer({ organizationId: (await createTestUser({ role: "owner" })).organizationId });
  const sessionA: AppSession = { user: { id: ownerA.id, role: "owner", organizationId: ownerA.organizationId } };
  await expect(getCustomerDetail(sessionA, customerB.id)).rejects.toThrow("Customer not found");
});

it("refuses to create a contact under another organization's customer, and creates no row", async () => {
  const ownerA = await createTestUser({ role: "owner" });
  const sessionA: AppSession = { user: { id: ownerA.id, role: "owner", organizationId: ownerA.organizationId } };
  const ownerB = await createTestUser({ role: "owner" });
  const customerB = await createTestCustomer({ organizationId: ownerB.organizationId });
  await expect(createCustomerContact(sessionA, customerB.id, { name: "Foreign" })).rejects.toThrow("Customer not found");
  const leaked = await db.select().from(customerContacts).where(eq(customerContacts.customerId, customerB.id));
  expect(leaked).toHaveLength(0);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx dotenv -e .env.local -- npx vitest run lib/data/customers.test.ts`
Expected: FAIL — `./customers` doesn't exist yet.

- [ ] **Step 3: Implement `lib/data/customers.ts` and the `db/test-helpers.ts` additions**

- [ ] **Step 4: Run test to verify it passes**

Run: `npx dotenv -e .env.local -- npx vitest run lib/data/customers.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add lib/data/customers.ts lib/data/customers.test.ts db/test-helpers.ts
git commit -m "feat: add lib/data/customers.ts with contacts and addresses"
```

---

### Task 3: `lib/data/customer-notes.ts`

**Files:**
- Create: `lib/data/customer-notes.ts`
- Test: `lib/data/customer-notes.test.ts` (new)

**Interfaces:**
- Consumes: Task 1's `customerNotes`/`customers` tables (schema only — does
  not call anything from Task 2).
- Produces:

```ts
export async function listCustomerNotes(session: AppSession, customerId: number): Promise<
  { id: number; body: string; createdAt: Date; userId: number; userName: string }[]
>
export async function createCustomerNote(session: AppSession, customerId: number, body: string): Promise<
  { id: number; customerId: number; userId: number; body: string; createdAt: Date }
>
```

Mirrors `lib/data/notes.ts` exactly, except authorization is `requireOwner`
+ a local `requireCustomerInOrganization` (this file's own copy, not
imported from `customers.ts` or Task 2 — see Global Constraints) instead
of `notes.ts`'s `getProjectDetail` delegation, since there is no carpenter
access to delegate to here.

- [ ] **Step 1: Write the failing test** — a happy-path list/create pair, plus:

```ts
it("refuses to list or create a note under another organization's customer", async () => {
  const ownerA = await createTestUser({ role: "owner" });
  const sessionA: AppSession = { user: { id: ownerA.id, role: "owner", organizationId: ownerA.organizationId } };
  const ownerB = await createTestUser({ role: "owner" });
  const customerB = await createTestCustomer({ organizationId: ownerB.organizationId });
  await expect(listCustomerNotes(sessionA, customerB.id)).rejects.toThrow("Customer not found");
  await expect(createCustomerNote(sessionA, customerB.id, "hej")).rejects.toThrow("Customer not found");
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx dotenv -e .env.local -- npx vitest run lib/data/customer-notes.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement `lib/data/customer-notes.ts`**

- [ ] **Step 4: Run test to verify it passes**

Run: `npx dotenv -e .env.local -- npx vitest run lib/data/customer-notes.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add lib/data/customer-notes.ts lib/data/customer-notes.test.ts
git commit -m "feat: add lib/data/customer-notes.ts"
```

---

### Task 4: `lib/data/customer-inquiries.ts` (Henvendelser)

**Files:**
- Create: `lib/data/customer-inquiries.ts`
- Test: `lib/data/customer-inquiries.test.ts` (new)

**Interfaces:**
- Consumes: Task 1's `customerInquiries`/`customers` tables (schema only).
- Produces:

```ts
export type CustomerInquiry = {
  id: number; organizationId: number; customerId: number | null;
  contactName: string | null; contactEmail: string | null; contactPhone: string | null;
  subject: string; description: string | null;
  status: "new" | "contacted" | "converted" | "closed";
  followUpAt: Date | null; createdAt: Date;
};

export async function listInquiries(session: AppSession): Promise<CustomerInquiry[]>
export async function createInquiry(session: AppSession, data: {
  customerId?: number; contactName?: string; contactEmail?: string; contactPhone?: string;
  subject: string; description?: string; followUpAt?: Date;
}): Promise<CustomerInquiry>
export async function updateInquiryStatus(session: AppSession, inquiryId: number, status: "new" | "contacted" | "converted" | "closed"): Promise<CustomerInquiry>
export async function getOverdueFollowUps(session: AppSession): Promise<CustomerInquiry[]>
```

`requireOwner` on every function. `createInquiry` calls a local
`requireCustomerInOrganization` only when `data.customerId` is given (it's
optional — an inquiry predating a known customer has none). `lib/data`
trusts well-typed input here and does not re-validate `subject` non-empty
or email/phone shape — that's `validation.ts`'s job at the UI layer (Task
13), matching this codebase's existing division of labor (e.g.
`createCarpenter` doesn't re-validate username format either).
`getOverdueFollowUps` filters `and(eq(organizationId, …), lt(followUpAt,
now()), notInArray(status, ["closed", "converted"]))` — use
`sql\`now()\`` or a passed-in `new Date()`, whichever this repo's existing
`lt(...)` usages elsewhere already do (check `time-entries.ts`'s pattern).

- [ ] **Step 1: Write the failing test** — happy-path create/list/updateStatus,
  plus the customerId-optional case and its organization boundary:

```ts
it("creates an inquiry with no customerId at all", async () => {
  const owner = await createTestUser({ role: "owner" });
  const session: AppSession = { user: { id: owner.id, role: "owner", organizationId: owner.organizationId } };
  const inquiry = await createInquiry(session, { subject: "Tilbud på tilbygning", contactName: "Jens", contactPhone: "12345678" });
  expect(inquiry.customerId).toBeNull();
});

it("refuses to create an inquiry linked to another organization's customer", async () => {
  const ownerA = await createTestUser({ role: "owner" });
  const sessionA: AppSession = { user: { id: ownerA.id, role: "owner", organizationId: ownerA.organizationId } };
  const ownerB = await createTestUser({ role: "owner" });
  const customerB = await createTestCustomer({ organizationId: ownerB.organizationId });
  await expect(createInquiry(sessionA, { subject: "x", customerId: customerB.id })).rejects.toThrow("Customer not found");
});

it("getOverdueFollowUps returns only this organization's past-due, still-open inquiries", async () => {
  // seed one overdue+open (included), one overdue+closed (excluded), one future (excluded), one in org B (excluded)
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx dotenv -e .env.local -- npx vitest run lib/data/customer-inquiries.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement `lib/data/customer-inquiries.ts`**

- [ ] **Step 4: Run test to verify it passes**

Run: `npx dotenv -e .env.local -- npx vitest run lib/data/customer-inquiries.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add lib/data/customer-inquiries.ts lib/data/customer-inquiries.test.ts
git commit -m "feat: add lib/data/customer-inquiries.ts"
```

---

### Task 5: `lib/data/projects.ts` — optional `customerId`/`customerAddressId`

**Files:**
- Modify: `lib/data/projects.ts`
- Test: `lib/data/projects.test.ts` (existing — add cases)

**Interfaces:**
- Consumes: Task 1's `projects.customerId`/`customerAddressId` columns and
  the `customers`/`customerAddresses` tables (schema only).
- Produces: `createProject`'s `data` parameter gains optional `customerId?:
  number; customerAddressId?: number`; `updateProject`'s `data` parameter
  gains the same two optional fields. No other signature changes —
  `getProjectDetail`'s returned row already includes the two new columns
  automatically (it selects the whole row with no column list).

Add two local, non-exported helpers to this file (same shape as the
existing `requireProjectInOrganization`/`requireUserInOrganization` right
above them):

```ts
async function requireCustomerInOrganization(customerId: number, organizationId: number): Promise<void>
async function requireCustomerAddressInOrganization(addressId: number, organizationId: number): Promise<void>
```

Both throw `"Not authorized"` (matching `requireUserInOrganization`'s
exact wording, since a caller-supplied customer/address id here is the
same class of cross-org-write risk `70c04df` already fixed for
project/user ids). `createProject` and `updateProject` call
`requireCustomerInOrganization` when `data.customerId != null` and
`requireCustomerAddressInOrganization` when `data.customerAddressId !=
null`, before the insert/update, and pass both fields straight through to
`.values()`/`.set()` when given.

- [ ] **Step 1: Write the failing test**

```ts
it("refuses to create a project with another organization's customerId, and creates no row", async () => {
  const ownerA = await createTestUser({ role: "owner" });
  const sessionA: AppSession = { user: { id: ownerA.id, role: "owner", organizationId: ownerA.organizationId } };
  const ownerB = await createTestUser({ role: "owner" });
  const customerB = await createTestCustomer({ organizationId: ownerB.organizationId });
  await expect(createProject(sessionA, { name: "x", address: "y", customerId: customerB.id })).rejects.toThrow("Not authorized");
});

it("accepts a project's own organization's customerId and customerAddressId", async () => {
  const owner = await createTestUser({ role: "owner" });
  const session: AppSession = { user: { id: owner.id, role: "owner", organizationId: owner.organizationId } };
  const customer = await createTestCustomer({ organizationId: owner.organizationId });
  const project = await createProject(session, { name: "x", address: "y", customerId: customer.id });
  expect(project.customerId).toBe(customer.id);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx dotenv -e .env.local -- npx vitest run lib/data/projects.test.ts -t "customer"`
Expected: FAIL — `data.customerId` doesn't type-check/isn't read yet.

- [ ] **Step 3: Implement**

- [ ] **Step 4: Run test to verify it passes**

Run: `npx dotenv -e .env.local -- npx vitest run lib/data/projects.test.ts`
Expected: PASS (new and all pre-existing cases in this file)

- [ ] **Step 5: Commit**

```bash
git add lib/data/projects.ts lib/data/projects.test.ts
git commit -m "feat: let projects optionally link to a customer and customer address"
```

---

### Task 6: `lib/email.ts` (Resend) + `lib/sms.ts` (GatewayAPI)

**Files:**
- Create: `lib/email.ts`, `lib/sms.ts`
- Modify: `package.json` (add `resend`), `CLAUDE.md` (document the three new env vars)
- Test: `lib/email.test.ts`, `lib/sms.test.ts` (new)

**Interfaces:**
- Consumes: nothing from this plan — pure infrastructure, no app tables.
- Produces:

```ts
// lib/email.ts
export async function sendEmail(to: string, subject: string, html: string): Promise<{ providerMessageId: string } | null>
// lib/sms.ts
export async function sendSms(to: string, message: string): Promise<{ providerMessageId: string } | null>
```

- [ ] **Step 1: Write the failing test**

```ts
// lib/email.test.ts
import { describe, it, expect, vi, beforeEach } from "vitest";

const { send } = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("resend", () => ({
  Resend: vi.fn().mockImplementation(function ResendMock() {
    return { emails: { send } };
  }),
}));

import { sendEmail } from "./email";

describe("sendEmail", () => {
  beforeEach(() => send.mockReset());

  it("sends via Resend and returns the provider message id", async () => {
    send.mockResolvedValueOnce({ data: { id: "abc123" }, error: null });
    const result = await sendEmail("test@example.com", "Emne", "<p>Hej</p>");
    expect(result).toEqual({ providerMessageId: "abc123" });
  });

  it("does not construct a client or call send when RESEND_API_KEY is missing", async () => {
    vi.resetModules();
    vi.stubEnv("RESEND_API_KEY", "");
    const { sendEmail: sendEmailWithoutKey } = await import("./email");
    const result = await sendEmailWithoutKey("test@example.com", "Emne", "<p>Hej</p>");
    expect(result).toBeNull();
    expect(send).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });
});
```

Write the analogous pair in `lib/sms.test.ts`, mocking `global.fetch`
instead of a `vi.mock`-ed module, asserting the missing-`GATEWAYAPI_API_TOKEN`
case never calls `fetch`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx dotenv -e .env.local -- npx vitest run lib/email.test.ts lib/sms.test.ts`
Expected: FAIL — neither file exists yet.

- [ ] **Step 3: Implement**

Run `npm install resend` first (no package needed for `lib/sms.ts` — plain
`fetch`).

`lib/email.ts`: construct `new Resend(process.env.RESEND_API_KEY)` at
module scope only when both `RESEND_API_KEY` and `RESEND_FROM_EMAIL` are
set (same not-null-guard shape as `lib/realtime.ts`'s `pusher` constant);
when either is missing, `console.warn(...)` and return `null` immediately,
no client constructed. When configured, call `resend.emails.send({ from:
process.env.RESEND_FROM_EMAIL, to, subject, html })` inside a try/catch;
on any thrown/rejected error or a truthy `error` field in the response,
log and return `null` (never throw — same reasoning as `notifyChange`, but
this function returns a value instead of being fire-and-forget void); on
success return `{ providerMessageId: result.data.id }`.

`lib/sms.ts`: guard on `GATEWAYAPI_API_TOKEN` alone. When set, `fetch`
`POST https://gatewayapi.com/rest/mtsms` with headers `{ Authorization:
\`Token ${process.env.GATEWAYAPI_API_TOKEN}\`, "Content-Type":
"application/json" }` (GatewayAPI's REST API uses the `Token` auth
scheme, not HTTP Basic — confirmed against their current docs) and body
`{ sender: "Nogh", message, recipients: [{ msisdn: Number(to) }] }` (`to`
is assumed already normalized to a bare international MSISDN with no `+`,
e.g. `"4512345678"` — normalizing a domestic 8-digit Danish number is the
caller's job, see Task 7). On a non-2xx response or thrown error, log and
return `null`; on success, parse the JSON body and return
`{ providerMessageId: String(result.ids[0]) }`. Add a comment noting
GatewayAPI is steering new customers toward a newer "Messaging API" on a
different host/endpoint — if the owner's real account is provisioned
there instead of the classic REST API, only this function's request
shape needs to change, not its signature or guard behavior.

In `CLAUDE.md`'s Environment section, add three entries after the Pusher
block, same style: `RESEND_API_KEY`, `RESEND_FROM_EMAIL`,
`GATEWAYAPI_API_TOKEN`, each marked "**Not currently configured in this
environment**" with the same "degrades silently" framing already used for
Pusher/Blob.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx dotenv -e .env.local -- npx vitest run lib/email.test.ts lib/sms.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add lib/email.ts lib/sms.ts lib/email.test.ts lib/sms.test.ts package.json package-lock.json CLAUDE.md
git commit -m "feat: add Resend email and GatewayAPI SMS wrappers, env-guarded"
```

---

### Task 7: `lib/data/customer-communications.ts`

**Files:**
- Create: `lib/data/customer-communications.ts`
- Test: `lib/data/customer-communications.test.ts` (new)

**Interfaces:**
- Consumes: Task 1's `customerCommunications`/`customers` tables, Task 6's
  `sendEmail`/`sendSms`.
- Produces:

```ts
export type CustomerCommunication = {
  id: number; customerId: number; channel: "email" | "sms" | "manual";
  subject: string | null; body: string; sentByUserId: number;
  providerMessageId: string | null;
  status: "sent" | "delivered" | "bounced" | "failed" | "logged"; createdAt: Date;
};

export async function listCommunicationsForCustomer(session: AppSession, customerId: number): Promise<CustomerCommunication[]>
export async function logManualCommunication(session: AppSession, customerId: number, data: { subject?: string; body: string }): Promise<CustomerCommunication>
export async function sendEmailToCustomer(session: AppSession, customerId: number, data: { to: string; subject: string; body: string }): Promise<CustomerCommunication>
export async function sendSmsToCustomer(session: AppSession, customerId: number, data: { to: string; body: string }): Promise<CustomerCommunication>
```

`requireOwner` + a local `requireCustomerInOrganization` on every
function. `logManualCommunication` always inserts `{ channel: "manual",
status: "logged", providerMessageId: null, sentByUserId: session.user.id
}` — never calls a provider. `sendEmailToCustomer` calls Task 6's
`sendEmail(data.to, data.subject, data.body)`; if it returns `null`,
throw `new Error("E-mail-afsendelse er ikke konfigureret endnu")` (Danish
— per Review Focus, this must reach the UI as a clear reason, not a
silent success) and insert no row; if it returns a value, insert `{
channel: "email", subject: data.subject, body: data.body, status: "sent",
providerMessageId: result.providerMessageId, sentByUserId: session.user.id
}`. `sendSmsToCustomer` first normalizes `data.to`: strip non-digits, and
if the result is exactly 8 digits, prepend `"45"` (a bare Danish domestic
number with no country code); then calls Task 6's `sendSms`, same
null-throws-Danish-error / value-inserts-row shape, throwing
`"SMS-afsendelse er ikke konfigureret endnu"`, with `channel: "sms"`,
`subject: null`.

- [ ] **Step 1: Write the failing test**

```ts
it("sendEmailToCustomer throws a Danish error and writes no row when Resend isn't configured", async () => {
  vi.resetModules();
  vi.stubEnv("RESEND_API_KEY", "");
  const { sendEmailToCustomer } = await import("./customer-communications");
  const owner = await createTestUser({ role: "owner" });
  const session: AppSession = { user: { id: owner.id, role: "owner", organizationId: owner.organizationId } };
  const customer = await createTestCustomer({ organizationId: owner.organizationId });

  await expect(
    sendEmailToCustomer(session, customer.id, { to: "kunde@example.com", subject: "Hej", body: "Test" })
  ).rejects.toThrow("E-mail-afsendelse er ikke konfigureret endnu");

  const rows = await db.select().from(customerCommunications).where(eq(customerCommunications.customerId, customer.id));
  expect(rows).toHaveLength(0);
  vi.unstubAllEnvs();
});

it("logManualCommunication never calls a provider and always logs with status 'logged'", async () => {
  // spy on lib/email.ts's sendEmail / lib/sms.ts's sendSms, assert neither is called
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx dotenv -e .env.local -- npx vitest run lib/data/customer-communications.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement `lib/data/customer-communications.ts`**

- [ ] **Step 4: Run test to verify it passes**

Run: `npx dotenv -e .env.local -- npx vitest run lib/data/customer-communications.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add lib/data/customer-communications.ts lib/data/customer-communications.test.ts
git commit -m "feat: add lib/data/customer-communications.ts"
```

---

### Task 8: Delivery-status webhooks

**Files:**
- Create: `app/api/webhooks/resend/route.ts`, `app/api/webhooks/gatewayapi/route.ts`
- Test: `app/api/webhooks/resend/route.test.ts`, `app/api/webhooks/gatewayapi/route.test.ts`

**Interfaces:**
- Consumes: Task 1's `customerCommunications` table directly via `db` —
  these are unauthenticated inbound requests with no `AppSession` at all;
  matching is solely by the provider's own `providerMessageId`, per
  Review Focus.
- Produces: `export async function POST(request: Request): Promise<Response>` in each route file.

`app/api/webhooks/resend/route.ts`: parse the JSON body as `{ type:
string; data: { email_id: string } }` (Resend's documented shape — every
email event carries `data.email_id`). Map `type === "email.delivered"` →
status `"delivered"`, `type === "email.bounced"` → status `"bounced"`,
anything else → no-op. When mapped, `UPDATE customerCommunications SET
status = … WHERE providerMessageId = data.email_id` (no `organizationId`
filter — there is no session to filter by, and `providerMessageId` is
already unique to exactly one row by construction). Always return
`new Response(null, { status: 200 })`, including when nothing matched or
the event type is unrecognized — never a 4xx/5xx for "nothing to do",
since providers retry on error statuses.

`app/api/webhooks/gatewayapi/route.ts`: parse the JSON body defensively —
accept either a single `{ id: string | number; status: string }` object or
an array of them (GatewayAPI's own delivery-report payload shape wasn't
confirmable from public docs at the time of writing; this is the lowest-
confidence part of this plan, same tolerance the spec itself gives
CVR-lookup's exact shape). Map `status` case-insensitively: `"DELIVERED"`
→ `"delivered"`; `"FAILED"`, `"UNDELIVERED"`, `"EXPIRED"`, `"REJECTED"` →
`"failed"`; anything else → no-op. Same match-by-`providerMessageId`-only,
same always-200 behavior as the Resend handler.

- [ ] **Step 1: Write the failing test**

```ts
// app/api/webhooks/resend/route.test.ts
it("marks the matching communication delivered and returns 200", async () => {
  const owner = await createTestUser({ role: "owner" });
  const customer = await createTestCustomer({ organizationId: owner.organizationId });
  const [row] = await db.insert(customerCommunications).values({
    organizationId: owner.organizationId, customerId: customer.id, channel: "email",
    body: "x", sentByUserId: owner.id, providerMessageId: "resend-abc", status: "sent",
  }).returning();

  const request = new Request("http://localhost/api/webhooks/resend", {
    method: "POST",
    body: JSON.stringify({ type: "email.delivered", data: { email_id: "resend-abc" } }),
  });
  const response = await POST(request);
  expect(response.status).toBe(200);

  const [updated] = await db.select().from(customerCommunications).where(eq(customerCommunications.id, row.id));
  expect(updated.status).toBe("delivered");
});

it("updates nothing and still returns 200 for an unknown message id", async () => {
  const request = new Request("http://localhost/api/webhooks/resend", {
    method: "POST",
    body: JSON.stringify({ type: "email.delivered", data: { email_id: "no-such-id" } }),
  });
  const response = await POST(request);
  expect(response.status).toBe(200);
});
```

Write the analogous pair for `gatewayapi/route.test.ts`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx dotenv -e .env.local -- npx vitest run app/api/webhooks/resend/route.test.ts app/api/webhooks/gatewayapi/route.test.ts`
Expected: FAIL — neither route exists yet.

- [ ] **Step 3: Implement both route handlers**

- [ ] **Step 4: Run test to verify it passes**

Run: `npx dotenv -e .env.local -- npx vitest run app/api/webhooks/resend/route.test.ts app/api/webhooks/gatewayapi/route.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add app/api/webhooks/resend/route.ts app/api/webhooks/gatewayapi/route.ts app/api/webhooks/resend/route.test.ts app/api/webhooks/gatewayapi/route.test.ts
git commit -m "feat: handle Resend and GatewayAPI delivery-status webhooks"
```

---

### Task 9: `lib/cvr-lookup.ts`

**Files:**
- Create: `lib/cvr-lookup.ts`
- Test: `lib/cvr-lookup.test.ts` (new)

**Interfaces:**
- Consumes: nothing from this plan — stateless, no tenant data, no `AppSession`.
- Produces:

```ts
export type CvrLookupResult = { name: string; address: string } | null;
export async function lookupCvr(cvr: string): Promise<CvrLookupResult>
```

`fetch(\`https://cvrapi.dk/api?search=${encodeURIComponent(cvr)}&country=dk\`)`.
A not-found response (cvrapi.dk returns an error-shaped body, e.g. `{
"error": true, ... }`, on no match) resolves to `null`. Any other failure
— non-2xx, network error, unparseable body — throws `new
Error("CVR-opslag er ikke tilgængeligt lige nu")` (Danish — this is a real
"the service is down" case the UI should show differently from "not
found", per the spec's explicit "handle not-found and API-unavailable").

- [ ] **Step 1: Write the failing test**

```ts
it("returns the company name and address for a known CVR", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ name: "Test A/S", address: "Testvej 1" }) }));
  await expect(lookupCvr("12345678")).resolves.toEqual({ name: "Test A/S", address: "Testvej 1" });
});

it("returns null when the CVR isn't found", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ error: true }) }));
  await expect(lookupCvr("00000000")).resolves.toBeNull();
});

it("throws a Danish error when the API is unavailable", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network down")));
  await expect(lookupCvr("12345678")).rejects.toThrow("CVR-opslag er ikke tilgængeligt lige nu");
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx dotenv -e .env.local -- npx vitest run lib/cvr-lookup.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement `lib/cvr-lookup.ts`**

- [ ] **Step 4: Run test to verify it passes**

Run: `npx dotenv -e .env.local -- npx vitest run lib/cvr-lookup.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add lib/cvr-lookup.ts lib/cvr-lookup.test.ts
git commit -m "feat: add CVR lookup via cvrapi.dk"
```

---

### Task 10: UI — `/kunder` list + create-customer dialog

**Files:**
- Create: `app/(owner)/kunder/page.tsx`, `app/(owner)/kunder/actions.ts`, `app/(owner)/kunder/validation.ts`
- Create: `components/customers/customer-roster.tsx`, `components/customers/customer-card.tsx`, `components/customers/new-customer-dialog.tsx`
- Modify: `middleware.ts`
- Test: `app/(owner)/kunder/validation.test.ts`, `components/customers/customer-roster.test.tsx`

**Interfaces:**
- Consumes: Task 2 (`listCustomers`, `createCustomer`), Task 9 (`lookupCvr`).
- Produces: `/kunder` route; `createCustomerAction(formData)` server action;
  a `lookupCvrAction(cvr: string)` server action thinly wrapping
  `lookupCvr`.

In `middleware.ts`, add `"/kunder"` and `"/henvendelser"` to
`OWNER_PREFIXES` together, in this one task — Task 13's Henvendelser UI
then depends on this file already being updated and does not touch
`middleware.ts` itself, avoiding two tasks editing the same line.

`app/(owner)/kunder/validation.ts`: a `createCustomerSchema` (zod, same
`.safeParse(formData)` pattern as `app/(owner)/medarbejdere/validation.ts`)
— `type: z.enum(["private", "business"])`, `name` required
("Navn er påkrævet"), `cvr` optional but if present must match `/^\d{8}$/`
("CVR skal være 8 cifre"), `email` optional but if present must be a valid
email, `phone` optional, `discountPercent` optional numeric 0–100,
`discountNote` optional.

`new-customer-dialog.tsx`: Danish labels "Ny kunde", type radio
"Privat"/"Erhverv", Name, CVR with a "Slå op" button calling
`lookupCvrAction` to prefill Name (and show the looked-up address as a
suggestion — the address itself becomes the customer's first
`customerAddresses` row, created via a second `createCustomerAddress`
call right after `createCustomer` succeeds, only when CVR lookup returned
one), Email, Phone, Rabat % + Rabatnote. Contacts/additional addresses are
added afterward on the detail page (Task 11) — mirrors
`new-project-dialog.tsx`'s own "create minimal, enrich on the detail page"
precedent, rather than a sprawling first-creation form.

`customer-roster.tsx`/`customer-card.tsx`: list view, name + type badge
("Privat"/"Erhverv") + CVR + phone, linking to `/kunder/[id]`
(Task 11) — mirrors `employee-roster.tsx`/`employee-card.tsx`'s structure.

No dedicated test for `new-customer-dialog.tsx` itself — this repo has no
component-test precedent for its dialog components either
(`new-employee-dialog.tsx` has none); verify it manually in the browser
(Step 4 below) instead.

- [ ] **Step 1: Write the failing test**

`app/(owner)/kunder/validation.test.ts` — valid input passes; missing
name, malformed CVR, malformed email each fail with the expected Danish
message (mirror `app/(owner)/medarbejdere/validation.test.ts`'s exact
assertion style). `components/customers/customer-roster.test.tsx` —
renders one customer's name, type badge and CVR (mirror
`employee-roster.test.tsx`'s exact assertion style).

- [ ] **Step 2: Run test to verify it fails**

Run: `npx dotenv -e .env.local -- npx vitest run "app/(owner)/kunder/validation.test.ts" components/customers/customer-roster.test.tsx`
Expected: FAIL — files don't exist yet.

- [ ] **Step 3: Implement**

- [ ] **Step 4: Run test to verify it passes, then verify manually**

Run: `npx dotenv -e .env.local -- npx vitest run "app/(owner)/kunder/validation.test.ts" components/customers/customer-roster.test.tsx`
Expected: PASS

Then: `npm run dev`, log in as owner, open `/kunder`, create a customer
with a CVR lookup, confirm it appears in the list.

- [ ] **Step 5: Commit**

```bash
git add "app/(owner)/kunder" components/customers middleware.ts
git commit -m "feat: add /kunder list and create-customer dialog"
```

---

### Task 11: UI — `/kunder/[id]` detail

**Files:**
- Create: `app/(owner)/kunder/[id]/page.tsx`
- Modify: `app/(owner)/kunder/actions.ts` (contact/address/note/communication actions)
- Create: `components/customers/customer-tabs.tsx`, `components/customers/contact-list.tsx`, `components/customers/address-list.tsx`, `components/customers/customer-note-list.tsx`, `components/customers/communication-log.tsx`, `components/customers/compose-message-dialog.tsx`
- Test: `components/customers/customer-tabs.test.tsx`

**Interfaces:**
- Consumes: Task 2 (`getCustomerDetail`, contact/address create+update),
  Task 3 (`listCustomerNotes`/`createCustomerNote`), Task 7
  (`listCommunicationsForCustomer`/`logManualCommunication`/
  `sendEmailToCustomer`/`sendSmsToCustomer`).
- Produces: `/kunder/[id]` page composing `getCustomerDetail` +
  `listCustomerNotes` + `listCommunicationsForCustomer` via `Promise.all`
  at the page level (the established convention this codebase already
  uses for project detail — independent `lib/data` calls composed by the
  page, not one mega-function), rendered through tabs: **Info** (fields +
  discount, edit form), **Kontakter**, **Adresser** (each row links to its
  ejendomskort — wired by Task 14), **Noter**, **Kommunikation** (log list
  + "Log besked" manual-entry form + "Send e-mail"/"Send SMS" compose
  dialog), **Projekter** (the `projects` array from `getCustomerDetail`,
  linking to each project's existing detail page).

`communication-log.tsx` renders `status` as a Danish badge: sent→"Sendt",
delivered→"Leveret", bounced→"Afvist", failed→"Fejlet", logged→"Logget".
`compose-message-dialog.tsx` has two modes (email/SMS), each calling the
matching Task 7 action; a caught thrown error (provider not configured)
surfaces as a toast with the thrown message verbatim (it's already
Danish).

- [ ] **Step 1: Write the failing test**

`components/customers/customer-tabs.test.tsx` — renders all six tab
labels, defaults to the first tab, switches tab on click (mirror
`components/projects/project-tabs.test.tsx`'s exact assertion style).

- [ ] **Step 2: Run test to verify it fails**

Run: `npx dotenv -e .env.local -- npx vitest run components/customers/customer-tabs.test.tsx`
Expected: FAIL

- [ ] **Step 3: Implement**

- [ ] **Step 4: Run test to verify it passes, then verify manually**

Run: `npx dotenv -e .env.local -- npx vitest run components/customers/customer-tabs.test.tsx`
Expected: PASS

Then: `npm run dev`, open a customer's detail page, add a contact, an
address, a note, log a manual communication, and confirm each tab shows
it. Confirm a compose attempt (email or SMS, both unconfigured in this
environment) shows the Danish "not configured" toast rather than a false
success.

- [ ] **Step 5: Commit**

```bash
git add "app/(owner)/kunder" components/customers
git commit -m "feat: add /kunder/[id] customer detail page"
```

---

### Task 12: Excel import

**Files:**
- Create: `lib/customer-import.ts`
- Modify: `app/(owner)/kunder/actions.ts` (new `importCustomersAction`), `components/customers/customer-roster.tsx` (an "Importér fra Excel" control)
- Modify: `package.json` (add `xlsx`)
- Test: `lib/customer-import.test.ts`

**Interfaces:**
- Consumes: Task 2 (`createCustomer`).
- Produces:

```ts
export type ImportRowResult = { row: number; success: boolean; error?: string; customerName?: string };
export async function importCustomersFromExcel(session: AppSession, fileBuffer: ArrayBuffer): Promise<ImportRowResult[]>
```

Fixed column order (v1, per spec), row 1 is a header and is skipped, data
starts at row 2: **Navn | Type (privat/erhverv) | CVR | Email | Telefon |
Rabat % | Note**. For each data row: `Navn` required (empty → `{ row, success:
false, error: "Navn mangler" }`); `Type` matched case-insensitively,
"privat"→`"private"`, "erhverv"→`"business"`, anything else → `{ row,
success: false, error: "Type skal være 'privat' eller 'erhverv'" }`; CVR/
Email/Telefon/Note copied through as-is if present; `Rabat %` parsed as a
number if present, non-numeric → row error. One `createCustomer` call per
valid row — no partial writes possible since there are no per-row
contacts/addresses in this v1 format (Review Focus: a bad row is recorded
and skipped, every other row still processes).

Parse via the `xlsx` package: `XLSX.read(fileBuffer)` →
`XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], {
header: 1 })` to get raw row arrays, bypassing header-name matching
entirely (this is a fixed-position format, not a named-column one).

- [ ] **Step 1: Write the failing test**

```ts
it("imports valid rows, skips an invalid one with its row number and reason, and creates no customer for it", async () => {
  const owner = await createTestUser({ role: "owner" });
  const session: AppSession = { user: { id: owner.id, role: "owner", organizationId: owner.organizationId } };
  const buffer = buildTestWorkbook([
    ["Navn", "Type", "CVR", "Email", "Telefon", "Rabat %", "Note"],
    ["Test A/S", "erhverv", "12345678", "a@test.dk", "12345678", "10", ""],
    ["", "privat", "", "", "", "", ""], // row 3: missing Navn
    ["Jens Jensen", "privat", "", "", "", "", ""],
  ]);

  const results = await importCustomersFromExcel(session, buffer);

  expect(results).toEqual([
    { row: 2, success: true, customerName: "Test A/S" },
    { row: 3, success: false, error: "Navn mangler" },
    { row: 4, success: true, customerName: "Jens Jensen" },
  ]);
  const created = await listCustomers(session);
  expect(created).toHaveLength(2);
});
```

(`buildTestWorkbook` is a small local test-file helper building an
in-memory `.xlsx` `ArrayBuffer` from an array of row arrays via
`XLSX.utils.aoa_to_sheet` + `XLSX.write(..., { type: "array" })`.)

- [ ] **Step 2: Run test to verify it fails**

Run: `npx dotenv -e .env.local -- npx vitest run lib/customer-import.test.ts`
Expected: FAIL — file doesn't exist yet.

- [ ] **Step 3: Implement**

Run `npm install xlsx` first.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx dotenv -e .env.local -- npx vitest run lib/customer-import.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add lib/customer-import.ts lib/customer-import.test.ts "app/(owner)/kunder/actions.ts" components/customers/customer-roster.tsx package.json package-lock.json
git commit -m "feat: add fixed-column Excel customer import"
```

---

### Task 13: UI — `/henvendelser` (Henvendelser pipeline)

**Files:**
- Create: `app/(owner)/henvendelser/page.tsx`, `app/(owner)/henvendelser/actions.ts`, `app/(owner)/henvendelser/validation.ts`
- Create: `components/inquiries/inquiry-list.tsx`, `components/inquiries/new-inquiry-dialog.tsx`
- Test: `app/(owner)/henvendelser/validation.test.ts`

**Interfaces:**
- Consumes: Task 4 (`listInquiries`, `createInquiry`, `updateInquiryStatus`,
  `getOverdueFollowUps`), Task 6 (`sendEmail`/`sendSms`, for the
  no-customer-yet follow-up path), Task 7 (`sendEmailToCustomer`/
  `sendSmsToCustomer`, for the linked-customer follow-up path), Task 10's
  `middleware.ts` update (already added `/henvendelser` — this task does
  not touch `middleware.ts`).
- Produces: `/henvendelser` route; `createInquiryAction(formData)`;
  `sendInquiryFollowUpAction(inquiryId, channel, message)`.

Pipeline list grouped/filterable by status ("Ny"/"Kontaktet"/
"Konverteret"/"Lukket"), overdue follow-ups visually flagged (from
`getOverdueFollowUps`) with a "Send opfølgning" button. `new-inquiry-
dialog.tsx`: subject, description, follow-up date, and either an existing-
customer picker (via `listCustomers`, Task 2) or free-text contact name/
email/phone for a not-yet-a-customer inquiry.

`sendInquiryFollowUpAction` resolves the inquiry; **if `customerId` is
set**, calls `sendEmailToCustomer`/`sendSmsToCustomer` (Task 7) so the
message lands in that customer's own communication history; **if
`customerId` is null** (per Review Focus — `customer_communications.
customerId` is `NOT NULL`, so there is nothing to attach a row to yet),
calls `sendEmail`/`sendSms` (Task 6) directly against the inquiry's own
`contactEmail`/`contactPhone` and writes no `customer_communications` row
— either way, on success it also calls `updateInquiryStatus(session,
inquiryId, "contacted")`, so the inquiry's own status is what records that
a follow-up happened in the no-customer case.

- [ ] **Step 1: Write the failing test**

`app/(owner)/henvendelser/validation.test.ts` — valid input passes;
missing subject fails; an inquiry with neither a `customerId` nor any
contact field fails with a clear Danish message (e.g. "Angiv en kunde
eller kontaktoplysninger").

- [ ] **Step 2: Run test to verify it fails**

Run: `npx dotenv -e .env.local -- npx vitest run "app/(owner)/henvendelser/validation.test.ts"`
Expected: FAIL

- [ ] **Step 3: Implement**

- [ ] **Step 4: Run test to verify it passes, then verify manually**

Run: `npx dotenv -e .env.local -- npx vitest run "app/(owner)/henvendelser/validation.test.ts"`
Expected: PASS

Then: `npm run dev`, create an inquiry with no customer, confirm "Send
opfølgning" shows the Danish not-configured toast (Resend/GatewayAPI are
unconfigured in this environment) rather than crashing or lying about
success, and that the inquiry's status still moved to "Kontaktet" only if
the send actually succeeded (it won't, here — confirm it correctly does
*not* advance status when the send throws).

- [ ] **Step 5: Commit**

```bash
git add "app/(owner)/henvendelser" components/inquiries
git commit -m "feat: add /henvendelser inquiry pipeline with follow-up reminders"
```

---

### Task 14: Ejendomskort (address history) view

**Files:**
- Modify: `lib/data/customers.ts` (add `getAddressHistory`)
- Create: `app/(owner)/kunder/[id]/adresser/[addressId]/page.tsx`
- Test: add cases to `lib/data/customers.test.ts`

**Interfaces:**
- Consumes: Task 2 (`customerAddresses`), existing `projectPhotos`/
  `projectDocuments` tables (direct `db` import, same as `projects.ts`'s
  own `getProjectActivity` already does).
- Produces:

```ts
export type AddressHistoryEntry = {
  projectId: number; projectName: string; projectStatus: string; projectCreatedAt: Date;
  photoUrls: string[];
  documents: { url: string; filename: string }[];
};
export async function getAddressHistory(session: AppSession, addressId: number): Promise<AddressHistoryEntry[]>
```

`requireOwner` + a local `requireCustomerAddressInOrganization` (this
file's own copy — same name/shape as the one added to `projects.ts` in
Task 5, intentionally duplicated per Global Constraints). Queries
`projects` where `eq(projects.customerAddressId, addressId)`, newest
first (`orderBy(desc(projects.createdAt))`... `projects` has no
`createdAt` column per `db/schema.ts` — order by `id desc` instead, which
is creation order for a `serial` PK), then for each project id, joins
`projectPhotos`/`projectDocuments` filtered by `projectId`.

- [ ] **Step 1: Write the failing test**

```ts
it("lists every project that ever pointed at this address, newest first, with its photos and documents", async () => {
  // create a customer + address, two projects pointing at it (via createProject's customerAddressId),
  // a photo on one and a document on the other, assert both appear with the right project ids,
  // newest project first, and that a project in another organization pointing at a same-shaped
  // address never appears.
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx dotenv -e .env.local -- npx vitest run lib/data/customers.test.ts -t "address history"`
Expected: FAIL

- [ ] **Step 3: Implement**

- [ ] **Step 4: Run test to verify it passes, then verify manually**

Run: `npx dotenv -e .env.local -- npx vitest run lib/data/customers.test.ts`
Expected: PASS

Then: `npm run dev`, link a project to a customer address (Task 15 must
also be done for the picker UI — if Task 15 hasn't landed yet, set
`customerAddressId` directly via a throwaway script instead), open the
address's ejendomskort page, confirm its projects/photos/documents show.

- [ ] **Step 5: Commit**

```bash
git add lib/data/customers.ts lib/data/customers.test.ts "app/(owner)/kunder"
git commit -m "feat: add ejendomskort address-history view"
```

---

### Task 15: Customer/address picker on project create/edit

**Files:**
- Modify: `app/(owner)/projekter/actions.ts`, `app/(owner)/projekter/validation.ts`, `components/projects/new-project-dialog.tsx`, `components/projects/edit-project-dialog.tsx`
- Modify: `lib/data/customers.ts` is NOT touched here — reuse Task 2's existing `listCustomers`/`listAddressesForCustomer` as-is
- Test: add cases to `app/(owner)/projekter/validation.test.ts`, `app/(owner)/projekter/actions.test.ts`

**Interfaces:**
- Consumes: Task 5 (`createProject`/`updateProject`'s new optional
  fields), Task 2 (`listCustomers`, `listAddressesForCustomer`).
- Produces: `new-project-dialog.tsx`/`edit-project-dialog.tsx` gain an
  optional "Kunde" select (populated via `listCustomers`) and, once a
  customer is chosen, an optional "Adresse" select (populated via
  `listAddressesForCustomer(session, customerId)`, re-fetched client-side
  on customer change) — both optional, so a project can still be created
  with just its own free-text `address` and no linked customer at all,
  exactly as today.

- [ ] **Step 1: Write the failing test**

Add a case to `app/(owner)/projekter/validation.test.ts`: `customerId`/
`customerAddressId` are accepted as optional numeric fields on the
existing create-project schema.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx dotenv -e .env.local -- npx vitest run "app/(owner)/projekter/validation.test.ts"`
Expected: FAIL

- [ ] **Step 3: Implement**

- [ ] **Step 4: Run test to verify it passes, then verify manually**

Run: `npx dotenv -e .env.local -- npx vitest run "app/(owner)/projekter/validation.test.ts" "app/(owner)/projekter/actions.test.ts"`
Expected: PASS

Then: `npm run dev`, create a project, pick a customer and one of its
addresses, confirm the saved project carries both ids (e.g. via its
ejendomskort page from Task 14 now showing this project).

- [ ] **Step 5: Commit**

```bash
git add "app/(owner)/projekter" components/projects/new-project-dialog.tsx components/projects/edit-project-dialog.tsx
git commit -m "feat: add a customer/address picker to project create and edit"
```

---

### Task 16: Cross-tenant isolation — extend the existing suite

**Files:**
- Modify: `lib/data/cross-tenant-isolation.test.ts` (existing, from the organizations plan)

**Interfaces:**
- Consumes: every task above.
- Produces: nothing downstream — this is the spec's own correctness bar
  for this module, same as the organizations plan's Task 13.

Extend the existing `beforeAll` two-organization fixture: each organization
also gets one customer (with one contact, one address, one note, one
inquiry, one logged communication) seeded directly via `db`. Add
`listCustomers`, `listInquiries` to the existing "no lib/data owner-wide
list function leaks organization B's rows into organization A's session"
test's array of calls. Add these explicit cases:

- [ ] **Step 1: Write the failing test**

```ts
it("getCustomerDetail throws for a cross-organization customer id even for an owner", async () => {
  await expect(getCustomerDetail(sessionA, customerB.id)).rejects.toThrow();
});

it("createCustomerContact/createCustomerAddress/createCustomerNote all reject a foreign customerId and create no row", async () => {
  await expect(createCustomerContact(sessionA, customerB.id, { name: "x" })).rejects.toThrow();
  await expect(createCustomerAddress(sessionA, customerB.id, { address: "x" })).rejects.toThrow();
  await expect(createCustomerNote(sessionA, customerB.id, "x")).rejects.toThrow();
  // assert via direct db select: no row referencing customerB.id was added by any of the three calls
});

it("createProject/updateProject reject a foreign customerId or customerAddressId and create/change no row", async () => {
  await expect(createProject(sessionA, { name: "x", address: "y", customerId: customerB.id })).rejects.toThrow();
  await expect(createProject(sessionA, { name: "x", address: "y", customerAddressId: addressB.id })).rejects.toThrow();
});

it("a webhook payload naming organization B's providerMessageId updates only that one row, with no organization check involved at all", async () => {
  // already proven generically in Task 8's own tests; this one case here just
  // confirms the id namespace itself never collides across the two seeded organizations
});
```

CVR lookup (Task 9) is deliberately not covered here: it is a stateless
external call with no stored tenant data on either side, so it has no
cross-tenant surface to test.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx dotenv -e .env.local -- npx vitest run lib/data/cross-tenant-isolation.test.ts`
Expected: at this point in the plan it should already PASS if Tasks 1–15
were done correctly — if it fails here, that's a real regression in an
earlier task, not a new feature to build (same framing as the
organizations plan's own Task 13).

- [ ] **Step 3: N/A — this task adds no production code**

- [ ] **Step 4: Run full suite to confirm nothing regressed**

Run: `npm test`
Expected: all pass

- [ ] **Step 5: Commit**

```bash
git add lib/data/cross-tenant-isolation.test.ts
git commit -m "test: extend cross-tenant isolation suite to cover customers"
```

---

## Final acceptance

- `npm test` and `npx tsc --noEmit` both clean.
- Re-run the read-only row-count snapshot against Normann & Hansen's real
  production database and confirm it is still unchanged — this plan never
  runs a single command against that database.
- Manual walkthrough (`npm run dev`, logged in as owner): create a
  customer via `/kunder` with a CVR lookup; add a contact, an address, and
  a note; log a manual communication; attempt an email/SMS send and
  confirm the Danish "not configured" error (both providers are
  unconfigured in this environment); create a Henvendelse with no
  customer yet; view an address's ejendomskort once a project points at
  it via the new picker on project create.
- Update `CLAUDE.md`'s "Phase status" section with a new entry
  summarizing what this plan built, matching the style of Phases 1–5's
  existing entries.
