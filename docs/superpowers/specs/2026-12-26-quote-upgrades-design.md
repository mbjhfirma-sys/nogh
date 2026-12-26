# Quote Upgrades: AI Drafting + Tracked Send — Design

## Intent and why

Phase B of the platform roadmap
(`docs/superpowers/specs/2026-12-26-platform-feature-roadmap-design.md`).
Quotes are the top-of-funnel moment for a carpentry firm — a faster,
sharper quote wins more jobs — and this is the smallest true gap of any
major roadmap area, since tilbud-foundation already shipped versioning,
an accept/reject link, PDF generation, and quote-level/line-level
discounting. This phase closes the remaining gap against Byggers'
shipped "Mester AI" quote assistance and tracked-send visibility, without
touching anything already built.

Confirmed by reading the live code before writing this doc (not assumed
from the roadmap doc's earlier, less-grounded description):

- `quotes` (`db/schema.ts:477-510`) has `accessToken`, `sentAt`,
  `respondedAt` but no view-tracking column at all — a customer opening
  the link leaves no trace today.
- `quoteLineItems` (`db/schema.ts:512-530`) already separates
  `costPricePerUnit`/`sellPricePerUnit` per line, and
  `components/quotes/public-quote-view.tsx:27` already destructures
  `costPricePerUnit` out before it ever reaches the customer-facing
  component — margin-hiding is **already correct**, not a gap.
- Neither table has a grouping/section concept — line items are a flat,
  `position`-ordered list.
- There is no AI SDK dependency anywhere in the codebase
  (`grep -rl "anthropic\|openai"` across all non-generated files: zero
  hits) and no catalog/price-list table exists yet (that's Phase F) — so
  AI drafting in this phase must price from the organization's own past
  quote line items, not a formal catalog, exactly as the roadmap doc's
  sequencing correction already states.
- `lib/quote-pdf.tsx` is a single 161-line renderer with one fixed visual
  layout — there is no template concept to select between.
- `sendQuote` (`lib/data/quotes.ts:561-665`) and the public page
  (`app/tilbud-svar/[token]/page.tsx`) are genuinely session-less on the
  customer side — the opaque `accessToken` is the sole authorization
  boundary. Any new write on that path (e.g. a view counter) must keep
  that property: no auth check, no new way to enumerate or guess a token.

## Goals

1. **AI-drafted line items.** Owner types a free-text job description;
   the system proposes a structured set of draft line items (description,
   category, quantity, unit, cost price, sell price) the owner reviews
   and edits before the quote is ever sent — AI never sends anything
   itself.
2. **Tracked send.** The owner can see whether and how many times the
   customer has opened the sent quote link, and when they last did.
3. **Grouped line-item sections.** Line items can be grouped under an
   optional section heading (e.g. "Materialer", "Arbejdsløn") instead of
   one flat list, in the editor, the PDF, and the public page.
4. **Multiple visual templates.** The owner picks one of a small, fixed
   set of visual styles for a quote's PDF and public page at send time.

## Non-goals

- A price/material catalog (Phase F) — AI drafting here prices from the
  organization's own historical quote lines only.
- Any change to the accept/reject authorization model, the exactly-once
  acceptance guarantee, or `acceptQuoteByToken`'s project-creation path —
  all untouched.
- A rich template *editor* — the template set is fixed and small (see
  Approach), not user-customizable layout/branding beyond what
  tenant-branding already wired in (logo, name).
- Multi-language quotes — Danish only, consistent with the rest of the
  product.

## Anti-goals (would-ship-but-shouldn't)

- AI drafting that fabricates a price with no grounding in the org's own
  data when it has no relevant history yet (a brand-new organization with
  zero past quotes) — the feature must degrade visibly (empty/zero
  prices the owner must fill in, never a silently invented number) rather
  than hallucinate confidently.
- A view-tracking write that weakens the public page's session-less
  design — e.g. by requiring a cookie, exposing a new enumerable id, or
  letting the write path leak whether a token exists before the page's
  existing null-check already would.
- Letting an AI-drafting failure (API error, malformed response, missing
  key) block or corrupt the existing manual quote-creation flow — AI
  drafting is additive to `createQuote`, never a required step in it.

## Approaches considered

**AI drafting data source — three options:**
1. **Formal price catalog** (rejected — Phase F dependency, and no such
   table exists yet; would make this phase block on one two phases away).
2. **Org's own past quote line items as few-shot grounding** (chosen) —
   query the organization's own `quoteLineItems` by simple text
   similarity on `description`/`category` (Postgres `ILIKE`/trigram, no
   new vector-search infra), feed the best matches to the model as
   price-reference examples alongside the free-text job description, and
   ask it to propose new lines. Zero new infrastructure, self-improving
   as an org sends more quotes, and the empty-history case degrades
   cleanly (no matches → the model is told to return zero-priced line
   items with a `needsPricing` flag the editor highlights, never invented
   numbers).
3. **General-knowledge-only drafting** (rejected) — ignoring the org's
   own prices entirely would produce plausible-looking but meaningless
   numbers for a market (Danish carpentry) the model has no grounded
   pricing data for; worse than the chosen approach for every org that
   has sent at least one prior quote, and no better for a brand-new one.

**AI provider — this is a new dependency, stated as my call:** Anthropic
Claude via `@anthropic-ai/sdk`, with a new `ANTHROPIC_API_KEY` env var,
following this project's existing missing-env-var-guard convention
(`CLAUDE.md`: Pusher/Blob degrade silently to a no-op rather than
throwing when unset). AI drafting is disabled with a clear Danish toast
when the key is absent — the rest of quotes (manual creation, send,
accept/reject, PDF) is completely unaffected either way. Reasoning model
call, not an agentic/tool-use loop — this is a single structured-output
request per draft.

**Grouping — two options:**
1. **A new `quote_sections` table** (rejected) — a real one-to-many
   entity for something that's really just a label on a line item adds a
   join and a CRUD surface for no behavior a nullable column doesn't
   already give.
2. **`quoteLineItems.sectionName: text, nullable`** (chosen) — items with
   the same `sectionName` render under one heading, in section-then-
   `position` order; `null` items render ungrouped at the top (today's
   existing behavior, unchanged for every quote created before this
   phase). Matches this project's existing preference for denormalized
   text over a new lookup table where the value has no other behavior
   attached (e.g. `externalContacts.title`).

**Templates — two options:**
1. **User-defined custom templates** (rejected) — real design-system
   work (layout editor, persistence, versioning) disproportionate to
   what Byggers itself ships ("multiple visual templates" — plural, not
   a builder).
2. **Fixed enum of 2-3 built-in styles** (chosen) —
   `quotes.template: pgEnum("quote_template", ["standard", "minimal", "detailed"])`,
   default `"standard"` (today's current single layout, unchanged for
   every existing quote). `"minimal"` drops category labels and
   per-line unit display for a terser one-page look; `"detailed"` adds
   section subtotals. Picked once at send time
   (`send-quote-dialog.tsx`'s existing dialog gains a template selector),
   stored on the quote, applied by both `renderQuotePdf` and
   `PublicQuoteView`.

## Data model additions

All additive — nothing existing modified or removed:

- `quotes.viewCount: integer, not null, default 0`
- `quotes.lastViewedAt: timestamp, nullable`
- `quotes.template: quoteTemplateEnum, not null, default "standard"`
- `quoteLineItems.sectionName: text, nullable`
- `quoteLineItems.needsPricing: boolean, not null, default false` — set
  by the AI-drafting path when it had no grounded price to propose for a
  line; never set by any other write path. Surfaced in the editor as a
  visible "pris mangler" flag so a zero-priced AI line can never
  silently reach a sent quote looking like a real $0 price.

No change to `quotes.accessToken`, the acceptance guard, or any existing
column.

## View tracking — where it hooks in

`app/tilbud-svar/[token]/page.tsx` already does one token-only lookup
through `getQuoteByToken` with no session. A new
`recordQuoteView(token)` function in `lib/data/quotes.ts`, called once
per page render right after a successful (non-null) `getQuoteByToken`
result, does a single `UPDATE quotes SET view_count = view_count + 1,
last_viewed_at = now() WHERE access_token = $1` — no new lookup, no new
information leaked (it only ever runs after the page has already
resolved a real quote), and no behavior change to what the page returns
to the browser. The owner's own quote-detail page
(`app/(owner)/tilbud/[id]/page.tsx`) is a different route entirely and
never calls this — only genuine customer page-loads increment it.
Shown on the owner's quote detail as "Set {viewCount} gang(e), senest
{lastViewedAt}" when `viewCount > 0`, nothing when it's still 0 (quote
sent but not yet opened).

## AI drafting — where it hooks in

A new entry point on `components/quotes/quote-editor.tsx` ("Generér med
AI" button, visible only when a server-read flag confirms
`ANTHROPIC_API_KEY` is configured) opens a dialog for a free-text job
description. A new server action calls a new `lib/ai/quote-draft.ts`
module: it queries the caller's own organization's `quoteLineItems`
(joined through `quotes.organizationId`) for the closest matches by
`description`/`category` text similarity, sends the job description plus
those matches to Claude as grounding, and gets back a structured list of
proposed line items (zod-validated; a response that fails validation is
retried once, then surfaces a Danish error toast — never partially
applied). The proposed lines are inserted as ordinary draft line items on
the quote (via the existing line-item write path, not a new one) for the
owner to edit exactly like any manually-entered line, with `needsPricing`
set wherever the model had no grounded match. The owner remains the only
one who can send the quote — this path only ever reaches `status:
"draft"`.

## What's left to the builder

- The exact Claude prompt/system-message wording and the zod schema for
  its structured output.
- The exact SQL/ILIKE similarity query for matching historical line
  items (a straightforward `ILIKE '%term%'` ranked by match count is
  sufficient — no new search infra).
- The exact visual difference in `"minimal"`/`"detailed"` beyond what's
  specified above (spacing, font-size choices) — same latitude the
  original PDF renderer already had.
- Danish copy for every new UI string (AI dialog, view-tracking badge,
  template selector, "pris mangler" flag), per this project's
  English-code/Danish-copy convention.
