# Integrations & Public API — Design

**Phase K of the platform feature roadmap**
(`docs/superpowers/specs/2026-12-26-platform-feature-roadmap-design.md`)
**Depends on:** Phase H's invoice reminder escalation (merged into
`main`) — this phase extends it with an SMS channel.

## Current state (confirmed by reading the live code) — more exists than the roadmap implies

- `lib/sms.ts`'s `sendSms` already exists (GatewayAPI, graceful
  not-configured guard matching this project's established pattern) and
  is already used for manual customer SMS from `kunder`/`henvendelser`.
  "SMS reminders" is not a new send mechanism — it's a new *automatic
  trigger* onto an already-working channel.
- `app/api/webhooks/{gatewayapi,resend}/route.ts` already verify
  **inbound** signed webhooks (HMAC/JWT) from GatewayAPI/Resend — useful
  as a reference pattern for signature verification, but the opposite
  direction from what this phase needs (Simpledesk *sending* signed
  webhooks *out* to a third party, not receiving them).
- No Google Calendar integration, no Zapier app, no Meta Ads
  integration, no API-key concept, and no outbound-webhook concept exist
  anywhere — confirmed by grep across `db/schema.ts`/`lib/`/`app/`.

## Scope correction: three of the roadmap's four items need real external developer accounts

- **Google Calendar two-way sync** needs a Google Cloud OAuth
  client (client ID/secret) registered in Google's own developer
  console, plus each owner going through a real OAuth consent flow —
  external account provisioning this session cannot do, the same
  category as Phase G/H's own deferred items.
- **A formal Zapier app** (the kind listed in Zapier's own app
  directory) requires registering as a Zapier developer and going
  through their app-review process — also external, also out of reach
  here.
- **Meta Ads lead import** needs a Meta for Developers app with Lead
  Ads API access, reviewed and approved by Meta — same category again.

**What this design builds instead**, so the roadmap's actual underlying
value is still delivered without inventing a fake integration nobody can
turn on:

- **A public, versioned, API-key-authenticated REST API** (read-only to
  start) over this org's own data, plus **outbound webhook
  subscriptions** the owner configures from Indstillinger (pick event
  types, give a target URL, get a signing secret). This is the
  foundation every one of the deferred integrations would actually sit
  on top of later (Zapier's own generic "Webhooks by Zapier"/"Webhooks
  by  REST API" triggers work directly against exactly this kind of
  API with zero formal partnership needed — delivering most of Zapier's
  real-world value today, without the developer-program dependency), and
  it's a real, complete, independently useful feature on its own (any
  owner technical enough to want Zapier can already wire one up against
  it manually).
- **SMS reminders**: extends Phase H's `getInvoicesNeedingReminder`/
  `sendInvoiceReminder` to also send via `sendSms` when the customer has
  a phone number, as a second channel alongside the existing email
  reminder — not a separate feature, an additive channel on an already-
  shipped one.
- **Google Calendar sync, the Zapier app listing, and Meta Ads import**
  are named here as explicitly deferred, not dropped — each would be
  additive once its own OAuth/developer-account setup exists, and
  nothing in this phase's own API/webhook design blocks adding them
  later (a future Calendar-sync job would just be another consumer of
  the same `lib/data` functions everything else already uses).

## Goals

- **API keys**: the owner generates one or more named API keys from
  Indstillinger (e.g. "Zapier", "Internt script"), each scoped to their
  own organization only, revocable, never shown again after creation
  (only its prefix, for identification — the same one-time-reveal
  convention most API-key UIs use, chosen here specifically so a leaked
  key can be told apart from others without the full secret ever being
  retrievable again).
- **Public REST API** (`/api/v1/...`, authenticated via `Authorization:
  Bearer <key>`, never cookie/session-based): read endpoints for
  projects, customers, quotes, and invoices, each scoped to the key's
  own `organizationId` the same way every existing `lib/data` function
  scopes by `session.user.organizationId` — via new, dedicated
  read-only functions built for this API, not the existing owner-scoped
  functions reused as-is (see Authentication below for why).
- **Outbound webhook subscriptions**: the owner registers a URL + a
  subset of event types (`quote.accepted`, `invoice.paid`,
  `project.created` to start — the highest-value, lowest-ambiguity
  events; more types are additive later). On that event, Simpledesk
  POSTs a signed JSON payload to the URL, retrying with backoff on a
  non-2xx response a fixed number of times before giving up and marking
  that delivery failed (visible to the owner, never silently dropped).
- **SMS invoice reminders**: `sendInvoiceReminder` sends an SMS (via
  `sendSms`) in addition to the existing email, whenever the customer's
  primary contact (or the customer itself) has a phone number on file.

## Non-goals / anti-goals

- No OAuth2 provider/consumer flow of any kind in this phase (API keys
  only — simpler, and this is exactly the self-serve integration shape
  Byggers' own public-API item implies, not a consumer-facing "Sign in
  with Simpledesk").
- No webhook event types beyond the three named above in this phase —
  YAGNI; adding a new event type later is purely additive (a new emit
  call site, no schema change needed beyond the type string itself).
- No UI for *building* a Zapier-style automation inside Simpledesk
  itself (e.g. "if X then Y" rules) — this phase is the integration
  surface other tools consume, not a workflow-automation feature of its
  own.
- No webhook payload includes anything beyond what the API itself would
  already return for that resource to that same API key — never a
  superset "internal" shape that leaks more than the REST API does.
- SMS reminders never replace the email reminder; they're additive. An
  invoice reminder with no phone number on file behaves exactly as
  today (email only), never an error.

## Data model

- `apiKeys`: `id`, `organizationId`, `name`, `keyHash` (the key is shown
  once at creation, then only its bcrypt hash is stored — same
  convention `users.password_hash` already uses, bcrypt already a
  dependency), `keyPrefix` (first 8 chars, stored in plaintext for
  display/identification), `createdAt`, `revokedAt` (nullable).
- `webhookSubscriptions`: `id`, `organizationId`, `url`, `secret`
  (random, shown once at creation — used to sign outbound payloads,
  never the API key itself), `eventTypes` (text array — Postgres native
  array, not a join table, since this is a short fixed-vocabulary list
  per subscription, read/written as a whole every time), `createdAt`,
  `disabledAt` (nullable — set automatically after a fixed number of
  consecutive failed deliveries, surfaced to the owner, re-enabled
  manually once they've fixed their endpoint).
- `webhookDeliveries`: `id`, `webhookSubscriptionId` (FK, cascade
  delete), `eventType`, `payload` (jsonb), `status` (enum: `pending` /
  `delivered` / `failed`), `attempts` (integer, default 0),
  `lastAttemptAt` (nullable), `createdAt` — an audit trail the owner can
  see, not just a fire-and-forget.

## Authentication for the public API

`AppSession.user.role` is a strict `"owner" | "carpenter"` union
(`lib/data/session.ts`) with no third value — widening it to fit an API
key would ripple into every existing role check in the codebase for a
phase that doesn't need to. Instead, a resolved API key never becomes an
`AppSession` at all: it becomes its own, smaller shape,
`{ organizationId: number }`, matching exactly how `getQuoteByToken`/
`getInvoiceByToken` already skip `AppSession` entirely and use their
token as the sole authorization. A request's `Authorization: Bearer
<key>` is checked against `apiKeys.keyHash` (bcrypt compare, same as
password login) for a non-revoked key, resolving that `organizationId`.
This phase's public-API read functions (`lib/data/public-api.ts`) are
new, dedicated functions that take `organizationId` directly and scope
every query to it — they are never the existing owner-scoped `lib/data`
functions reused as-is, specifically so a leaked key can never reach an
owner-only *mutation* (which this phase doesn't expose anyway, since
v1 is read-only).

## Outbound webhook delivery and retry

On a subscribed event, a `webhookDeliveries` row is created
(`status: "pending"`) and a delivery attempt fires immediately: POST the
payload with an `X-Simpledesk-Signature` header
(`HMAC-SHA256(secret, rawBody)`, verifiable the same way the existing
inbound webhook routes already verify GatewayAPI/Resend's signatures,
just computed by Simpledesk instead of checked by it). A non-2xx
response or network error increments `attempts` and schedules one retry
(fixed: 3 total attempts, no configurable backoff policy in this phase —
YAGNI); after the 3rd failure the delivery is marked `failed` and, if
this subscription's last 5 deliveries were *all* failed, the
subscription itself is auto-disabled (`disabledAt` set) so a dead
endpoint doesn't silently accumulate failed attempts forever.

## Authorization

Owner-only for managing API keys/webhook subscriptions
(`requireOwner(session)`, duplicated locally). The public API itself
uses the key-resolved pseudo-session described above, not a normal
owner/carpenter session at all.

## UI

A new "Integrationer" section in Indstillinger: an API-keys list
(name, prefix, created date, revoke button, "Opret ny nøgle" showing the
full key once in a copyable, dismiss-to-confirm-you've-saved-it dialog)
and a webhook-subscriptions list (URL, event types, status, a
delivery-history drill-down, enable/disable).

## Reused patterns

- Signed-payload verification shape: `app/api/webhooks/gatewayapi/route.ts`'s
  HMAC verification, mirrored in reverse for outbound signing.
- Key hashing: `users.password_hash`'s existing bcrypt convention.
- Missing-external-capability disclosure style: matches `CLAUDE.md`'s
  `BLOB_READ_WRITE_TOKEN` note and every prior phase's own scope
  corrections.
