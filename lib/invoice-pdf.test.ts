// @vitest-environment node
import { describe, expect, it } from "vitest";
import zlib from "zlib";
import { renderInvoicePdf, type InvoicePdfData } from "./invoice-pdf";
import type { InvoiceLineItem } from "./data/invoices";

function lineItem(overrides: Partial<InvoiceLineItem> = {}): InvoiceLineItem {
  return {
    id: 1,
    organizationId: 1,
    invoiceId: 1,
    position: 0,
    description: "Snedkerarbejde",
    quantity: 10,
    costPricePerUnit: 300,
    sellPricePerUnit: 550,
    sourceHoursEntryId: null,
    sourceMaterialId: null,
    createdAt: new Date(),
    ...overrides,
  };
}

/** See lib/quote-pdf.test.ts's own extractPdfText for why this is needed -
 * identical approach, duplicated here rather than shared since both are
 * self-contained test files. */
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

describe("renderInvoicePdf", () => {
  it("resolves to a non-empty Buffer whose first bytes are the PDF magic number", async () => {
    const data: InvoicePdfData = {
      invoice: { invoiceNumber: "F-2026-0001", issuedAt: "2026-12-01", dueAt: "2026-12-15" },
      organizationName: "Tømrerfirmaet Jensen",
      customerName: "Jens Jensen",
      lineItems: [lineItem()],
    };

    const buffer = await renderInvoicePdf(data);

    expect(buffer.length).toBeGreaterThan(0);
    expect(buffer.subarray(0, 4).toString("latin1")).toBe("%PDF");
  });

  it("never renders the cost price, only sell-side numbers", async () => {
    const data: InvoicePdfData = {
      invoice: { invoiceNumber: "F-2026-0002", issuedAt: "2026-12-01", dueAt: "2026-12-15" },
      organizationName: "Tømrerfirmaet Jensen",
      customerName: "Mette Nielsen",
      lineItems: [lineItem({ description: "Terrassebrædder", quantity: 1, costPricePerUnit: 876, sellPricePerUnit: 543 })],
    };

    const buffer = await renderInvoicePdf(data);
    const text = extractPdfText(buffer);

    expect(text).toContain("543");
    expect(text).not.toContain("876");
  });

  it("is headed by the sending organization's own name, not the platform's", async () => {
    const buffer = await renderInvoicePdf({
      invoice: { invoiceNumber: "F-2026-0003", issuedAt: null, dueAt: null },
      organizationName: "Hansens Snedkeri",
      customerName: "Mette Nielsen",
      lineItems: [lineItem()],
    });
    const text = extractPdfText(buffer);

    expect(text).toContain("Hansens Snedkeri");
    expect(text).not.toContain("Simpledesk");
  });

  it("includes the invoice number and customer name", async () => {
    const buffer = await renderInvoicePdf({
      invoice: { invoiceNumber: "F-2026-0004", issuedAt: "2026-12-01", dueAt: "2026-12-15" },
      organizationName: "Tømrerfirmaet Jensen",
      customerName: "Mette Nielsen",
      lineItems: [lineItem()],
    });
    const text = extractPdfText(buffer);

    expect(text).toContain("F-2026-0004");
    expect(text).toContain("Mette Nielsen");
  });
});
