import Anthropic from "@anthropic-ai/sdk";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { quotes, quoteLineItems } from "@/db/schema";

const MODEL = "claude-sonnet-5-6";

export const QA_CHECKLIST_DRAFT_NOT_CONFIGURED = "AI-generering er ikke konfigureret (mangler ANTHROPIC_API_KEY)";
export const QA_CHECKLIST_DRAFT_FAILED = "AI-generering af tjekliste mislykkedes. Prøv igen, eller opret punkterne manuelt.";

// Constructed lazily, inside the function that needs it, rather than at
// module load - so a missing ANTHROPIC_API_KEY is only ever discovered (and
// tests can stub it per-test via vi.stubEnv) at call time, never at import
// time.
function getClient(): Anthropic {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error(QA_CHECKLIST_DRAFT_NOT_CONFIGURED);
  return new Anthropic({ apiKey });
}

const draftItemsSchema = z.array(z.object({ description: z.string().min(1) })).min(1);

function buildPrompt(lineItems: { description: string }[], retry: boolean): string {
  const base =
    `Du er tømrermester og skal lave en kvalitetssikrings-tjekliste for et byggeprojekt. ` +
    `Her er linjerne fra det tilbud, projektet blev oprettet ud fra:\n\n` +
    lineItems.map((item) => `- ${item.description}`).join("\n") +
    `\n\nLav en liste af konkrete kvalitetssikringspunkter, der dækker disse linjer - ` +
    `opfind ikke punkter, der ikke har noget med dem at gøre. ` +
    `Svar udelukkende med gyldig JSON: en liste af objekter med feltet "description" (en streng, på dansk). ` +
    `Intet andet end JSON'en i svaret.`;
  return retry ? `${base}\n\nDit forrige svar var ikke gyldig JSON. Svar udelukkende med gyldig JSON denne gang.` : base;
}

// One retry on a response that doesn't parse/validate as the expected shape -
// never a second attempt beyond that, so a genuinely misbehaving model fails
// fast with a clear Danish error rather than looping.
async function requestDraftItems(lineItems: { description: string }[]): Promise<{ description: string }[]> {
  const client = getClient();

  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await client.messages.create({
      model: MODEL,
      max_tokens: 1024,
      messages: [{ role: "user", content: buildPrompt(lineItems, attempt > 0) }],
    });
    const textBlock = response.content.find((block): block is Anthropic.TextBlock => block.type === "text");
    if (textBlock) {
      try {
        const parsed = JSON.parse(textBlock.text);
        return draftItemsSchema.parse(parsed);
      } catch {
        // fall through to the retry below
      }
    }
  }
  throw new Error(QA_CHECKLIST_DRAFT_FAILED);
}

/**
 * Grounded exclusively in the project's own originating quote - the one
 * `acceptQuoteByToken` (lib/data/quotes.ts) wrote `projectId` onto when the
 * customer accepted it. A project with no such quote (created directly, or
 * simply never had one accepted into it) gets the explicit `{ noQuote: true }`
 * result instead of a fabricated generic checklist - checked before any AI
 * call is ever made, so an unconfigured ANTHROPIC_API_KEY never surfaces for
 * a project this would return noQuote for anyway.
 */
export async function draftQaChecklistItems(
  organizationId: number,
  projectId: number
): Promise<{ description: string }[] | { noQuote: true }> {
  const [quote] = await db
    .select({ id: quotes.id })
    .from(quotes)
    .where(and(eq(quotes.projectId, projectId), eq(quotes.organizationId, organizationId)))
    .limit(1);
  if (!quote) return { noQuote: true };

  const lineItems = await db
    .select({ description: quoteLineItems.description })
    .from(quoteLineItems)
    .where(and(eq(quoteLineItems.quoteId, quote.id), eq(quoteLineItems.organizationId, organizationId)))
    .orderBy(quoteLineItems.position);

  return requestDraftItems(lineItems);
}
