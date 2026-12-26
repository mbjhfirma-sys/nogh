import { describe, it, expect, afterEach, vi } from "vitest";
import { extractInvoiceFromPdf, INVOICE_EXTRACTION_NOT_CONFIGURED } from "./invoice-extraction";

const mockCreate = vi.fn();
vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    messages = { create: mockCreate };
  },
}));

afterEach(() => {
  vi.unstubAllEnvs();
  mockCreate.mockReset();
});

describe("extractInvoiceFromPdf", () => {
  it("throws INVOICE_EXTRACTION_NOT_CONFIGURED when ANTHROPIC_API_KEY is unset", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    await expect(extractInvoiceFromPdf("base64pdf")).rejects.toThrow(INVOICE_EXTRACTION_NOT_CONFIGURED);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("returns extractionFailed: true with all-null fields when the model's response doesn't parse", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-test");
    mockCreate.mockResolvedValue({ content: [{ type: "text", text: "not json at all" }] });

    const result = await extractInvoiceFromPdf("base64pdf");

    expect(result).toEqual({
      supplierName: null,
      invoiceNumber: null,
      invoiceDate: null,
      total: null,
      lineItems: [],
      extractionFailed: true,
    });
    expect(mockCreate).toHaveBeenCalledTimes(2);
  });

  it("returns the parsed fields when the model responds with valid JSON", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-test");
    mockCreate.mockResolvedValueOnce({
      content: [
        {
          type: "text",
          text: JSON.stringify({
            supplierName: "Stark Trælast",
            invoiceNumber: "F-2026-001",
            invoiceDate: "2026-12-01",
            total: 1250.5,
            lineItems: [{ description: "Skruer 4x40", quantity: 10, unitPrice: 5 }],
          }),
        },
      ],
    });

    const result = await extractInvoiceFromPdf("base64pdf");

    expect(result).toEqual({
      supplierName: "Stark Trælast",
      invoiceNumber: "F-2026-001",
      invoiceDate: "2026-12-01",
      total: 1250.5,
      lineItems: [{ description: "Skruer 4x40", quantity: 10, unitPrice: 5 }],
      extractionFailed: false,
    });
    expect(mockCreate).toHaveBeenCalledTimes(1);

    // Verify the document content block shape sent to the model.
    const call = mockCreate.mock.calls[0][0];
    const content = call.messages[0].content;
    expect(content[0]).toEqual({
      type: "document",
      source: { type: "base64", media_type: "application/pdf", data: "base64pdf" },
    });
    expect(content[1].type).toBe("text");
  });

  it("succeeds on the second attempt after a first invalid response", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-test");
    mockCreate
      .mockResolvedValueOnce({ content: [{ type: "text", text: "garbage" }] })
      .mockResolvedValueOnce({
        content: [
          {
            type: "text",
            text: JSON.stringify({
              supplierName: "Trælast A/S",
              invoiceNumber: null,
              invoiceDate: null,
              total: 500,
              lineItems: [],
            }),
          },
        ],
      });

    const result = await extractInvoiceFromPdf("base64pdf");

    expect(result.extractionFailed).toBe(false);
    expect(result.supplierName).toBe("Trælast A/S");
    expect(mockCreate).toHaveBeenCalledTimes(2);
  });
});
