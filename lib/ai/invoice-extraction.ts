import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";

const MODEL = "claude-sonnet-5-6";

export const INVOICE_EXTRACTION_NOT_CONFIGURED = "AI-udtræk af fakturaer er ikke konfigureret (mangler ANTHROPIC_API_KEY)";

// Constructed lazily, inside the function that needs it, rather than at
// module load - mirrors lib/ai/qa-checklist-draft.ts's getClient(), so a
// missing ANTHROPIC_API_KEY is only discovered at call time (and tests can
// stub it per-test via vi.stubEnv), never at import time.
function getClient(): Anthropic {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error(INVOICE_EXTRACTION_NOT_CONFIGURED);
  return new Anthropic({ apiKey });
}

const extractionSchema = z.object({
  supplierName: z.string().nullable(),
  invoiceNumber: z.string().nullable(),
  invoiceDate: z.string().nullable(),
  total: z.number().nullable(),
  lineItems: z.array(z.object({ description: z.string(), quantity: z.number(), unitPrice: z.number() })),
});

export type ExtractedInvoice = z.infer<typeof extractionSchema> & { extractionFailed: boolean };

function buildPrompt(retry: boolean): string {
  const base =
    `Du er bogholder og skal udtrække oplysninger fra en leverandørfaktura (vedhæftet som PDF). ` +
    `Svar udelukkende med gyldig JSON - intet andet end JSON'en i svaret - med felterne:\n` +
    `- "supplierName": leverandørens navn, eller null hvis det ikke kan læses\n` +
    `- "invoiceNumber": fakturanummer, eller null hvis det ikke kan læses\n` +
    `- "invoiceDate": fakturadato i formatet "YYYY-MM-DD", eller null hvis det ikke kan læses\n` +
    `- "total": fakturaens totalbeløb som et tal, eller null hvis det ikke kan læses\n` +
    `- "lineItems": en liste af linjer med "description" (streng), "quantity" (tal) og "unitPrice" (tal) - tom liste, hvis ingen linjer kan læses\n\n` +
    `Opfind aldrig en værdi du ikke kan læse i dokumentet - brug null (eller en tom liste) i stedet.`;
  return retry ? `${base}\n\nDit forrige svar var ikke gyldig JSON. Svar udelukkende med gyldig JSON denne gang.` : base;
}

const allNulls: Omit<ExtractedInvoice, "extractionFailed"> = {
  supplierName: null,
  invoiceNumber: null,
  invoiceDate: null,
  total: null,
  lineItems: [],
};

/**
 * Never throws on a parse/extraction failure - that's what extractionFailed:
 * true (with every field null) is for, so a PDF the model can't read as an
 * invoice at all still produces a reviewable row rather than losing the
 * upload. Only throws INVOICE_EXTRACTION_NOT_CONFIGURED when
 * ANTHROPIC_API_KEY is unset, same as qa-checklist-draft.ts. Retries once on
 * a response that doesn't parse/validate, same loop shape as
 * requestDraftItems there - a second failure returns the all-nulls result
 * instead of throwing.
 */
export async function extractInvoiceFromPdf(pdfBase64: string): Promise<ExtractedInvoice> {
  const client = getClient();

  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await client.messages.create({
      model: MODEL,
      max_tokens: 1024,
      messages: [
        {
          role: "user",
          content: [
            { type: "document", source: { type: "base64", media_type: "application/pdf", data: pdfBase64 } },
            { type: "text", text: buildPrompt(attempt > 0) },
          ],
        },
      ],
    });
    const textBlock = response.content.find((block): block is Anthropic.TextBlock => block.type === "text");
    if (textBlock) {
      try {
        const parsed = JSON.parse(textBlock.text);
        return { ...extractionSchema.parse(parsed), extractionFailed: false };
      } catch {
        // fall through to the retry below
      }
    }
  }
  return { ...allNulls, extractionFailed: true };
}
