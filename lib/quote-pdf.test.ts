// @react-pdf/renderer's Node build needs real Node streams/Buffer semantics;
// under this project's default jsdom test environment its renderToBuffer
// output comes back with a corrupted compressed stream (wrong zlib header,
// wrong declared /Length) - force Node here, same as a DOM-free module needs.
// @vitest-environment node
import { describe, expect, it } from "vitest";
import zlib from "zlib";
import { renderQuotePdf, type QuotePdfData } from "./quote-pdf";
import type { QuoteLineItem } from "./data/quotes";

function lineItem(overrides: Partial<QuoteLineItem> = {}): QuoteLineItem {
  return {
    id: 1,
    organizationId: 1,
    quoteId: 1,
    position: 0,
    description: "Snedkerarbejde",
    category: null,
    quantity: 10,
    unit: "timer",
    costPricePerUnit: 300,
    sellPricePerUnit: 550,
    sectionName: null,
    needsPricing: false,
    createdAt: new Date(),
    ...overrides,
  };
}

/**
 * Decodes the text actually drawn in a PDF's content streams, so a test can
 * assert on what a customer opening the PDF would see. @react-pdf/renderer's
 * content streams are FlateDecode-compressed, and text is drawn via Tj/TJ
 * operators with either literal "(...)" or hex "<...>" encoded strings (often
 * split into several adjacent hex runs per word, interleaved with numeric
 * kerning adjustments) - this inflates every stream and concatenates the
 * decoded string/hex operands in document order, which is enough for a
 * substring search without pulling in a full PDF-parsing dependency.
 */
function extractPdfText(buffer: Buffer): string {
  const raw = buffer.toString("latin1");
  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let decoded = "";
  let streamMatch: RegExpExecArray | null;
  while ((streamMatch = streamRegex.exec(raw)) !== null) {
    const streamBytes = Buffer.from(streamMatch[1], "latin1");
    try {
      decoded += zlib.inflateSync(streamBytes).toString("latin1");
    } catch {
      decoded += streamMatch[1];
    }
  }

  let text = "";
  const tokenRegex = /<([0-9A-Fa-f]+)>|\(((?:\\.|[^\\()])*)\)/g;
  let tokenMatch: RegExpExecArray | null;
  while ((tokenMatch = tokenRegex.exec(decoded)) !== null) {
    const [, hex, literal] = tokenMatch;
    if (hex !== undefined) {
      for (let i = 0; i < hex.length; i += 2) {
        text += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16));
      }
    } else if (literal !== undefined) {
      text += literal.replace(/\\(.)/g, "$1");
    }
  }
  return text;
}

describe("renderQuotePdf", () => {
  it("resolves to a non-empty Buffer whose first bytes are the PDF magic number", async () => {
    const data: QuotePdfData = {
      quote: { quoteNumber: "2026-0001", version: 1, title: "Køkkenrenovering", discountPercent: null },
      organizationName: "Tømrerfirmaet Jensen",
      customerName: "Jens Jensen",
      customerAddress: "Testvej 1, 8000 Aarhus C",
      lineItems: [lineItem()],
    };

    const buffer = await renderQuotePdf(data);

    expect(buffer.length).toBeGreaterThan(0);
    expect(buffer.subarray(0, 4).toString("latin1")).toBe("%PDF");
  });

  it("never renders the cost price or coverage data, only sell-side numbers", async () => {
    const data: QuotePdfData = {
      quote: { quoteNumber: "2026-0002", version: 1, title: "Terrasse", discountPercent: 10 },
      organizationName: "Tømrerfirmaet Jensen",
      customerName: "Mette Nielsen",
      customerAddress: "Skovvej 12, 2100 København Ø",
      lineItems: [
        lineItem({ description: "Terrassebrædder", quantity: 1, costPricePerUnit: 876, sellPricePerUnit: 543 }),
      ],
    };

    const buffer = await renderQuotePdf(data);
    const text = extractPdfText(buffer);

    // Sanity check: the extraction actually finds rendered sell-side text,
    // so the absence check below isn't just a vacuously-passing empty string.
    // Both numbers stay under 1000 so Danish "." thousands-grouping (e.g.
    // "1.234,00 kr.") can't split a number and hide a real match/non-match.
    expect(text).toContain("543");
    expect(text).not.toContain("876");
  });

  it("is headed by the sending organization's own name, not the platform's", async () => {
    const buffer = await renderQuotePdf({
      quote: { quoteNumber: "2026-0003", version: 1, title: "Terrasse", discountPercent: null },
      organizationName: "Hansens Snedkeri",
      customerName: "Mette Nielsen",
      customerAddress: null,
      lineItems: [lineItem()],
    });
    const text = extractPdfText(buffer);

    expect(text).toContain("Hansens Snedkeri");
    expect(text).not.toContain("Simpledesk");
  });

  it("renders a section heading above items that share a sectionName", async () => {
    const buffer = await renderQuotePdf({
      quote: { quoteNumber: "2026-0004", version: 1, title: "Badeværelse", discountPercent: null },
      organizationName: "Tømrerfirmaet Jensen",
      customerName: "Mette Nielsen",
      customerAddress: null,
      lineItems: [
        lineItem({ description: "Fliser", sectionName: "Materialer" }),
        lineItem({ description: "Arbejdsløn", sectionName: null }),
      ],
    });
    const text = extractPdfText(buffer);
    expect(text).toContain("Materialer");
  });

  it("renders no section heading when no line item has a sectionName (pre-existing quote)", async () => {
    const buffer = await renderQuotePdf({
      quote: { quoteNumber: "2026-0005", version: 1, title: "Carport", discountPercent: null },
      organizationName: "Tømrerfirmaet Jensen",
      customerName: "Mette Nielsen",
      customerAddress: null,
      lineItems: [lineItem({ description: "Træ", sectionName: null }), lineItem({ description: "Søm", sectionName: null })],
    });
    const text = extractPdfText(buffer);
    expect(text).not.toContain("Materialer");
    expect(text).toContain("Træ");
    expect(text).toContain("Søm");
  });
});
