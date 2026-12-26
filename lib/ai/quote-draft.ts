import { and, eq, ilike, or } from "drizzle-orm";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { db } from "@/db";
import { quoteLineItems } from "@/db/schema";
import type { QuoteLineItem } from "@/lib/data/quotes";

// Errors here always carry a Danish, user-facing message - the server action
// in app/(owner)/tilbud/ai-draft-actions.ts (Task 6) surfaces err.message
// directly as a toast, never a generic fallback.
export class QuoteDraftError extends Error {}

const MISCONFIGURED_MESSAGE = "AI-udkast er ikke konfigureret endnu";
const DRAFT_FAILED_MESSAGE =
  "Tilbuddet kunne ikke genereres automatisk — prøv igen eller udfyld linjerne manuelt";

// Read lazily inside each function (never cached at module scope) so
// isAiDraftingConfigured() and draftQuoteLineItems() both reflect per-test
// vi.stubEnv changes without needing vi.resetModules() + a dynamic import.
export function isAiDraftingConfigured(): boolean {
  return !!process.env.ANTHROPIC_API_KEY;
}

/** Same-organization past line items whose description textually overlaps the
 *  given job description - the grounding set draftQuoteLineItems() uses both
 *  to prompt the model with real prices and to decide whether it has any
 *  basis at all for estimating a price (see the Global Constraint in the
 *  plan: no grounding anywhere → every returned line is forced to
 *  needsPricing:true, zero-priced). */
export async function findSimilarLineItems(
  organizationId: number,
  jobDescription: string,
  limit = 10
): Promise<QuoteLineItem[]> {
  const terms = jobDescription
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length > 2);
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

const draftedLineItemSchema = z.object({
  description: z.string(),
  category: z.string().nullable(),
  quantity: z.number(),
  unit: z.string().nullable(),
  costPricePerUnit: z.number(),
  sellPricePerUnit: z.number(),
  sectionName: z.string().nullable(),
  needsPricing: z.boolean(),
});
const draftedLineItemsSchema = z.array(draftedLineItemSchema);

export type DraftedLineItem = z.infer<typeof draftedLineItemSchema>;

const MODEL = "claude-sonnet-5-6";
const MAX_ATTEMPTS = 2; // one retry, per the plan's Global Constraints

function buildPrompt(jobDescription: string, groundingExamples: QuoteLineItem[]): string {
  const examplesText =
    groundingExamples.length > 0
      ? groundingExamples
          .map(
            (e) =>
              `- ${e.description} (kategori: ${e.category ?? "ingen"}, enhed: ${e.unit ?? "ingen"}, kostpris/enhed: ${e.costPricePerUnit}, salgspris/enhed: ${e.sellPricePerUnit})`
          )
          .join("\n")
      : "Ingen tidligere tilbudslinjer fundet for denne virksomhed.";

  return `Du hjælper en dansk tømrervirksomhed med at udkaste tilbudslinjer til en ny opgave.

Opgavebeskrivelse: "${jobDescription}"

Virksomhedens tidligere, lignende tilbudslinjer (brug disse som grundlag for realistiske priser):
${examplesText}

Svar KUN med et JSON-array af objekter. Hvert objekt skal have nøjagtigt disse felter:
description (string), category (string eller null), quantity (number), unit (string eller null),
costPricePerUnit (number), sellPricePerUnit (number), sectionName (string eller null), needsPricing (boolean).

Hvis du ikke har noget grundlag for at estimere en pris for en linje, sæt costPricePerUnit og
sellPricePerUnit til 0 og needsPricing til true for netop den linje. Svar udelukkende med JSON -
ingen forklarende tekst, ingen kodeblok-markering.`;
}

function extractText(response: { content: Array<{ type: string; text?: string }> }): string {
  const block = response.content.find((b) => b.type === "text" && typeof b.text === "string");
  if (!block || typeof block.text !== "string") {
    throw new Error("Anthropic response had no text content block");
  }
  return block.text;
}

function parseJsonArray(text: string): unknown {
  // The prompt asks for bare JSON, but models sometimes wrap it in a
  // ```json fence anyway - strip one if present before parsing.
  const trimmed = text
    .trim()
    .replace(/^```(?:json)?\n?/, "")
    .replace(/\n?```$/, "");
  return JSON.parse(trimmed);
}

/** Drafts quote line items for a free-text job description, grounded in the
 *  organization's own past quoteLineItems. Never invents a price with no
 *  grounding: when findSimilarLineItems finds nothing at all for this job
 *  description, every returned line is forced to
 *  needsPricing:true, costPricePerUnit:0, sellPricePerUnit:0 regardless of
 *  what the model proposed. */
export async function draftQuoteLineItems(
  organizationId: number,
  jobDescription: string
): Promise<DraftedLineItem[]> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new QuoteDraftError(MISCONFIGURED_MESSAGE);

  const groundingExamples = await findSimilarLineItems(organizationId, jobDescription);
  const hasGrounding = groundingExamples.length > 0;
  const prompt = buildPrompt(jobDescription, groundingExamples);
  const client = new Anthropic({ apiKey });

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const response = await client.messages.create({
        model: MODEL,
        max_tokens: 2048,
        messages: [{ role: "user", content: prompt }],
      });
      const parsed = draftedLineItemsSchema.parse(parseJsonArray(extractText(response)));
      return hasGrounding
        ? parsed
        : parsed.map((line) => ({ ...line, needsPricing: true, costPricePerUnit: 0, sellPricePerUnit: 0 }));
    } catch (err) {
      if (attempt === MAX_ATTEMPTS) throw new QuoteDraftError(DRAFT_FAILED_MESSAGE);
    }
  }
  // Unreachable: the loop above always either returns or throws on its final attempt.
  throw new QuoteDraftError(DRAFT_FAILED_MESSAGE);
}
