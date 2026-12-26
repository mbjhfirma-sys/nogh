# Integrations & Public API (Phase K) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the owner generate revocable API keys and read their own
org's projects/customers/quotes/invoices through a versioned public
REST API, register outbound webhook subscriptions that fire signed
payloads on key events, and get an SMS alongside email when an invoice
reminder goes out.

**Architecture:** Three new tables (`apiKeys`, `webhookSubscriptions`,
`webhookDeliveries`); a key-resolution helper returning a bare
`{ organizationId }` (never an `AppSession` — see the spec's
Authentication section for why); `lib/data/public-api.ts` (new,
dedicated read functions); `lib/webhooks.ts` (`emitWebhookEvent` + the
signed-delivery/retry logic); an extension to Phase H's
`sendInvoiceReminder`; a new "Integrationer" Indstillinger section.

**Tech Stack:** Next.js 15 Route Handlers, Drizzle ORM, `bcryptjs`
(already a dependency, used by `auth.ts`), `node:crypto` (HMAC signing,
same module the existing inbound-webhook routes already use), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-26-integrations-public-api-design.md`

## Global Constraints

- All new tables carry `organizationId` (denormalized) per `CLAUDE.md`'s
  session-first rule, except `webhookDeliveries`, which inherits scope
  through `webhookSubscriptionId` (same join-table convention as
  `purchaseOrderLineItems`).
- A resolved API key is never turned into an `AppSession` — public-API
  read functions take `organizationId: number` directly, never
  `session: AppSession`, so there is no code path by which an API key
  could reach an owner-only mutation.
- An API key's full value exists only in the HTTP response at creation
  time — never logged, never stored anywhere but as its bcrypt hash.
- Every public-API read endpoint's response shape matches what that
  resource's existing owner-facing page already shows — never a richer
  "internal" shape that leaks more than an owner would already see
  about their own data (there is no cross-org concern here, only a
  completeness-of-scoping one).
- A webhook payload for an event is built from the same read shape the
  public API itself would return for that resource — never a separate,
  divergent shape to keep in sync by hand.
- Owner-only throughout for key/subscription management
  (`requireOwner(session)`, duplicated locally).
- All user-facing copy is Danish. Code, comments, identifiers stay
  English.

## Review Focus

- A request with a revoked or unknown API key must be rejected (401)
  before any query runs — never fall through to "no organizationId,
  return everything" or "return another org's data."
- A public-API read for organization A must never return organization
  B's rows, even when A's key is otherwise perfectly valid — a
  same-shape cross-tenant leak test, the kind `CLAUDE.md`'s own Phase 1
  precedent calls out as this kind of feature's real job to prove.
- A webhook delivery that gets a non-2xx response on all 3 attempts must
  be marked `failed`, not silently retried forever or silently marked
  `delivered`.
- A subscription whose last 5 deliveries are all `failed` must be
  auto-disabled; one with a mix of failed and delivered in its last 5
  must not be.
- `sendInvoiceReminder` must still complete successfully (email only) for
  a customer with no phone number on file anywhere — the SMS send is
  additive and its absence is never an error.

---

## Task 1: Schema and API-key CRUD

**Files:**
- Modify: `db/schema.ts` (add `apiKeys`, `webhookSubscriptions`,
  `webhookDeliveries`, `webhookDeliveryStatusEnum`)
- Modify: `db/test-helpers.ts`
- Create: `lib/data/api-keys.ts`
- Create: `lib/data/api-keys.test.ts`

**Interfaces:**
- Produces: `ApiKey` type (never includes the raw key, only `keyPrefix`);
  `createApiKey(session, name: string): Promise<{ apiKey: ApiKey;
  rawKey: string }>` (generates a random 32-byte key via
  `randomBytes(32).toString("base64url")`, hashes it with `bcrypt.hash`
  same cost factor `auth.ts` already uses, stores the hash + an 8-char
  prefix, returns the raw key **only this once**); `listApiKeys(session):
  Promise<ApiKey[]>`; `revokeApiKey(session, id): Promise<void>` (sets
  `revokedAt` — idempotent, no error if already revoked); a separate,
  non-session function `resolveApiKey(rawKey: string): Promise<{
  organizationId: number } | null>` (bcrypt-compares against every
  non-revoked key's hash — see Task 2 for why this can't look up by a
  plaintext index; returns `null` for no match or a revoked key).

- [ ] **Step 1: Write failing tests**

```typescript
it("creates an API key, returning the raw key only in the creation response", async () => { ... });
it("lists keys without ever exposing the raw key or hash", async () => { ... });
it("revokes a key, after which resolveApiKey no longer resolves it", async () => { ... });
it("revoking an already-revoked key is a no-op, not an error", async () => { ... });
it("resolveApiKey returns null for an unknown raw key", async () => { ... });
it("rejects a non-owner session for create/list/revoke", async () => { ... });
```

- [ ] **Step 2: Run tests, verify they fail**

- [ ] **Step 3: Add schema**

```typescript
export const apiKeys = pgTable("api_keys", {
  id: serial("id").primaryKey(),
  organizationId: integer("organization_id").notNull().references(() => organizations.id),
  name: text("name").notNull(),
  keyHash: text("key_hash").notNull(),
  keyPrefix: text("key_prefix").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  revokedAt: timestamp("revoked_at"),
});
```

- [ ] **Step 4: Implement `lib/data/api-keys.ts`**. `resolveApiKey` must
  compare against every non-revoked key in the system (there's no
  `organizationId` to scope by yet — that's what it's resolving), so
  it fetches all non-revoked `keyHash`/`organizationId` pairs and
  `bcrypt.compare`s the raw key against each until one matches or the
  list is exhausted — acceptable at this product's scale (a handful of
  keys per org, not thousands of orgs), not a performance concern worth
  a lookup-table redesign in this phase (YAGNI).

- [ ] **Step 5: Run tests, verify they pass**

- [ ] **Step 6: Add `apiKeys` to `db/test-helpers.ts`**

- [ ] **Step 7: `npm run db:generate` + review + `npm run db:migrate`**
  (confirm DB host first)

- [ ] **Step 8: Run full test suite, verify green**

- [ ] **Step 9: Commit**

```bash
git add db/schema.ts db/test-helpers.ts lib/data/api-keys.ts lib/data/api-keys.test.ts drizzle/
git commit -m "feat: add API key schema and CRUD"
```

---

## Task 2: Public API read endpoints

**Files:**
- Create: `lib/data/public-api.ts`
- Create: `lib/data/public-api.test.ts`
- Create: `lib/api-auth.ts`
- Create: `lib/api-auth.test.ts`
- Create: `app/api/v1/projects/route.ts`
- Create: `app/api/v1/customers/route.ts`
- Create: `app/api/v1/quotes/route.ts`
- Create: `app/api/v1/invoices/route.ts`

**Interfaces:**
- Consumes: `resolveApiKey` (Task 1).
- Produces: `requireApiKey(request: Request): Promise<{ organizationId:
  number }>` (reads `Authorization: Bearer <key>`, calls `resolveApiKey`,
  throws a typed `ApiAuthError` the route handlers catch and turn into a
  401 JSON response — never a 500 — when missing/invalid);
  `listProjectsForApi(organizationId)`, `listCustomersForApi
  (organizationId)`, `listQuotesForApi(organizationId)`,
  `listInvoicesForApi(organizationId)` — each a thin, read-only query
  scoped by `organizationId` alone, returning the same field shape that
  resource's owner-facing list already shows (read each existing
  owner-facing list function first to match its shape, don't invent a
  new one).

- [ ] **Step 1: Write failing tests for `requireApiKey`**

```typescript
it("resolves organizationId from a valid Bearer key", async () => { ... });
it("throws ApiAuthError for a missing Authorization header", async () => { ... });
it("throws ApiAuthError for an unknown or revoked key", async () => { ... });
```

- [ ] **Step 2: Run tests, verify they fail**

- [ ] **Step 3: Implement `requireApiKey`/`ApiAuthError`**

- [ ] **Step 4: Run tests, verify they pass**

- [ ] **Step 5: Write failing tests for the four `*ForApi` functions,
  including one cross-tenant leak test per resource**

```typescript
it("returns only organization A's projects when called with A's organizationId", async () => { ... });
it("never returns organization B's projects when called with A's organizationId, even when B has projects", async () => { ... });
// repeat the same pair of assertions for customers, quotes, invoices
```

- [ ] **Step 6: Run tests, verify they fail**

- [ ] **Step 7: Implement the four functions in `lib/data/public-api.ts`**

- [ ] **Step 8: Run tests, verify they pass**

- [ ] **Step 9: Implement the four route handlers**, each: call
  `requireApiKey`, catch `ApiAuthError` → `NextResponse.json({ error },
  { status: 401 })`, else call its matching `*ForApi` function and
  return it as JSON.

- [ ] **Step 10: Run full test suite, verify green; `npx tsc --noEmit`
  clean**

- [ ] **Step 11: Commit**

```bash
git add lib/data/public-api.ts lib/data/public-api.test.ts lib/api-auth.ts lib/api-auth.test.ts app/api/v1/
git commit -m "feat: add public API key auth and read endpoints"
```

---

## Task 3: Outbound webhook subscriptions and delivery

**Files:**
- Modify: `db/schema.ts` (add `webhookSubscriptions`,
  `webhookDeliveries`, `webhookDeliveryStatusEnum`)
- Modify: `db/test-helpers.ts`
- Create: `lib/data/webhooks.ts`
- Create: `lib/data/webhooks.test.ts`
- Create: `lib/webhook-delivery.ts`
- Create: `lib/webhook-delivery.test.ts`

**Interfaces:**
- Produces: `WebhookSubscription`/`WebhookDelivery` types;
  `createWebhookSubscription(session, data: { url: string; eventTypes:
  string[] }): Promise<{ subscription: WebhookSubscription; secret:
  string }>` (generates a random secret shown once, same
  shown-once convention as Task 1's API key); `listWebhookSubscriptions
  (session)`; `disableWebhookSubscription`/`enableWebhookSubscription
  (session, id)`; `listWebhookDeliveries(session, subscriptionId)`;
  `deliverWebhook(subscription: WebhookSubscription, eventType: string,
  payload: unknown): Promise<void>` (creates a `webhookDeliveries` row;
  the secret must be recoverable to sign each delivery, not just
  comparable like a password, so unlike an API key it is stored
  **encrypted, not hashed** (symmetric, not one-way) via
  `node:crypto`'s `createCipheriv`/`AES-256-GCM`, keyed by a new
  `WEBHOOK_SECRET_ENCRYPTION_KEY` env var. Unlike the account-based gaps
  in other phases (Stripe, QuickBooks/Xero, a Zapier developer account),
  this key needs no external account — generate one locally with
  `openssl rand -hex 32`, add it to this worktree's `.env.local`, and
  note in `CLAUDE.md`'s Environment section (same style as the existing
  `PUSHER_*`/`BLOB_READ_WRITE_TOKEN` entries) that it must also be set
  on the production Vercel deployment before this feature works there.
  Signs the JSON body with `createHmac("sha256", decryptedSecret)
  .update(body).digest("hex")`; POSTs with `X-Simpledesk-Signature:
  <hex>`, retries up to 3 total attempts on a non-2xx/network error,
  marks `delivered`/`failed` accordingly, and auto-disables the
  subscription when its last 5 deliveries are all `failed`);
  `emitWebhookEvent(organizationId: number, eventType: string, payload:
  unknown): Promise<void>` (fire-and-forget, mirroring
  `lib/realtime.ts`'s `notifyChange()` shape exactly — never throws,
  looks up every enabled subscription for this org subscribed to this
  `eventType`, calls `deliverWebhook` for each).

- [ ] **Step 1: Write failing tests**

```typescript
it("creates a subscription, returning the secret only in the creation response", async () => { ... });
it("delivers successfully on the first attempt, marking the delivery delivered", async () => {
  // stub global.fetch to return 200
});
it("retries up to 3 total attempts on a non-2xx response, then marks failed", async () => { ... });
it("auto-disables a subscription whose last 5 deliveries are all failed", async () => { ... });
it("does not disable a subscription with a mix of failed and delivered in its last 5", async () => { ... });
it("emitWebhookEvent never throws even when deliverWebhook's fetch rejects", async () => { ... });
it("emitWebhookEvent only delivers to subscriptions subscribed to that eventType", async () => { ... });
it("throws WEBHOOK_ENCRYPTION_NOT_CONFIGURED when WEBHOOK_SECRET_ENCRYPTION_KEY is unset", async () => { ... });
```

- [ ] **Step 2: Run tests, verify they fail**

- [ ] **Step 3: Add schema**

```typescript
export const webhookDeliveryStatusEnum = pgEnum("webhook_delivery_status", ["pending", "delivered", "failed"]);

export const webhookSubscriptions = pgTable("webhook_subscriptions", {
  id: serial("id").primaryKey(),
  organizationId: integer("organization_id").notNull().references(() => organizations.id),
  url: text("url").notNull(),
  secretEncrypted: text("secret_encrypted").notNull(),
  eventTypes: text("event_types").array().notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  disabledAt: timestamp("disabled_at"),
});

export const webhookDeliveries = pgTable("webhook_deliveries", {
  id: serial("id").primaryKey(),
  webhookSubscriptionId: integer("webhook_subscription_id").notNull().references(() => webhookSubscriptions.id, { onDelete: "cascade" }),
  eventType: text("event_type").notNull(),
  payload: jsonb("payload").notNull(),
  status: webhookDeliveryStatusEnum("status").notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  lastAttemptAt: timestamp("last_attempt_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});
```

- [ ] **Step 4: Implement `lib/data/webhooks.ts`/`lib/webhook-delivery.ts`**

- [ ] **Step 5: Run tests, verify they pass**

- [ ] **Step 6: Add the two tables to `db/test-helpers.ts`**

- [ ] **Step 7: `npm run db:generate` + review + `npm run db:migrate`**
  (confirm DB host first)

- [ ] **Step 8: Wire `emitWebhookEvent` into the three named event
  sources**: `quote.accepted` (in `lib/data/quotes.ts`'s
  `acceptQuoteByToken`), `invoice.paid` (in `lib/data/invoices.ts`'s
  `markInvoicePaid`), `project.created` (in `lib/data/projects.ts`'s
  `createProject`) — each call fire-and-forget, same call-site shape
  `notifyChange()` already has at each of these (check whether
  `notifyChange()` is already called at each site; add the
  `emitWebhookEvent` call alongside it, not replacing it).

- [ ] **Step 9: Run full test suite, verify green**

- [ ] **Step 10: Commit**

```bash
git add db/schema.ts db/test-helpers.ts lib/data/webhooks.ts lib/data/webhooks.test.ts lib/webhook-delivery.ts lib/webhook-delivery.test.ts lib/data/quotes.ts lib/data/invoices.ts lib/data/projects.ts drizzle/
git commit -m "feat: add outbound webhook subscriptions and delivery"
```

---

## Task 4: SMS invoice reminders

**Files:**
- Modify: `lib/data/invoices.ts`
- Modify: `lib/data/invoices.test.ts`

**Interfaces:**
- Consumes: `sendSms` (`lib/sms.ts`, already exists).
- Produces: no new exported function — `sendInvoiceReminder` (already
  exists, Phase H) is extended internally: after its existing email
  send, resolve an SMS recipient the same way
  `resolveInvoiceRecipientEmail` already resolves an email recipient
  (primary contact's phone, falling back to the customer's own phone,
  via a new file-local `resolveInvoiceRecipientPhone`), and if one
  exists, call `sendSms(phone, message)` with a short Danish message
  naming the invoice number and the public link. A `sendSms` failure
  (including "not configured") is caught and logged, never thrown —
  the reminder's own success is defined by the email send succeeding,
  exactly as it already is today, per Global Constraints.

- [ ] **Step 1: Write failing tests**

```typescript
it("sends an SMS in addition to the email when the customer has a phone number", async () => { ... });
it("completes successfully with email only when no phone number exists anywhere", async () => { ... });
it("completes successfully even when sendSms returns not-configured", async () => { ... });
```

(Mock `sendSms` per `lib/sms.ts`'s own existing test-mocking convention
— check `lib/data/customer-communications.test.ts`'s or
`app/(owner)/kunder/actions.test.ts`'s existing `vi.mock("@/lib/sms")`
usage first to match it exactly.)

- [ ] **Step 2: Run tests, verify they fail**

- [ ] **Step 3: Implement the extension**

- [ ] **Step 4: Run tests, verify they pass**

- [ ] **Step 5: Run full test suite, verify green**

- [ ] **Step 6: Commit**

```bash
git add lib/data/invoices.ts lib/data/invoices.test.ts
git commit -m "feat: add an SMS channel to invoice reminders"
```

---

## Task 5: Integrationer owner UI

**Files:**
- Create: `app/(owner)/indstillinger/integrationer/page.tsx` (or as a
  tab/section within the existing Indstillinger page — read
  `components/settings/settings-navigator.tsx` first to match whichever
  structure it already uses for sectioning, tab vs. sub-route)
- Create: `app/(owner)/indstillinger/integrationer/actions.ts`
- Create: `app/(owner)/indstillinger/integrationer/actions.test.ts`
- Create: `components/settings/api-keys-panel.tsx`
- Create: `components/settings/webhook-subscriptions-panel.tsx`

**Interfaces:**
- Consumes: everything from Tasks 1 and 3.

- [ ] **Step 1: Write failing tests for the server actions**
  (`createApiKeyAction(name)`, `revokeApiKeyAction(id)`,
  `createWebhookSubscriptionAction(url, eventTypes)`,
  `toggleWebhookSubscriptionAction(id, enabled: boolean)` — thin
  wrappers, `revalidatePath` on the Integrationer route)

- [ ] **Step 2: Run tests, verify they fail**

- [ ] **Step 3: Implement the server actions**

- [ ] **Step 4: Run tests, verify they pass**

- [ ] **Step 5: Implement `ApiKeysPanel`** (list + "Opret ny nøgle"
  dialog showing the raw key once, with a copy button and an explicit
  "Jeg har gemt nøglen" dismiss-to-confirm step before it's hidden for
  good, matching the design doc's one-time-reveal convention) and
  `WebhookSubscriptionsPanel` (list + create form with a URL input and
  checkboxes for the three event types + a delivery-history
  drill-down per subscription, same shown-once secret convention).

- [ ] **Step 6: Wire both panels into the Integrationer
  section/route**

- [ ] **Step 7: Run full test suite, verify green; `npx tsc --noEmit`
  clean**

- [ ] **Step 8: Commit**

```bash
git add "app/(owner)/indstillinger/" components/settings/api-keys-panel.tsx components/settings/webhook-subscriptions-panel.tsx
git commit -m "feat: add Integrationer owner UI for API keys and webhooks"
```
