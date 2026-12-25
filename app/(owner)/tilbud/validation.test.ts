import { describe, it, expect } from "vitest";
import { createQuoteSchema, updateQuoteDraftSchema, quoteLineItemSchema } from "./validation";

const validLineItem = {
  description: "Materialer",
  quantity: 10,
  unit: "timer",
  costPricePerUnit: 100,
  sellPricePerUnit: 150,
};

describe("quoteLineItemSchema", () => {
  it("accepts a valid line item", () => {
    expect(quoteLineItemSchema.safeParse(validLineItem).success).toBe(true);
  });

  it("accepts a line item with only the required fields", () => {
    const result = quoteLineItemSchema.safeParse({
      description: "Træ",
      quantity: 1,
      costPricePerUnit: 10,
      sellPricePerUnit: 20,
    });
    expect(result.success).toBe(true);
  });

  it("rejects a negative quantity", () => {
    const result = quoteLineItemSchema.safeParse({ ...validLineItem, quantity: -1 });
    expect(result.success).toBe(false);
  });

  it("rejects a negative costPricePerUnit", () => {
    const result = quoteLineItemSchema.safeParse({ ...validLineItem, costPricePerUnit: -10 });
    expect(result.success).toBe(false);
  });

  it("rejects a negative sellPricePerUnit", () => {
    const result = quoteLineItemSchema.safeParse({ ...validLineItem, sellPricePerUnit: -10 });
    expect(result.success).toBe(false);
  });

  it("rejects a missing description", () => {
    const result = quoteLineItemSchema.safeParse({ ...validLineItem, description: "" });
    expect(result.success).toBe(false);
  });
});

describe("createQuoteSchema", () => {
  const validQuote = {
    customerId: 1,
    title: "Nyt køkken",
    lineItems: [validLineItem],
  };

  it("accepts valid input with only the required fields", () => {
    expect(createQuoteSchema.safeParse(validQuote).success).toBe(true);
  });

  it("accepts valid input with every optional field set", () => {
    const result = createQuoteSchema.safeParse({
      ...validQuote,
      customerAddressId: 2,
      discountPercent: 10,
    });
    expect(result.success).toBe(true);
  });

  it("accepts an empty lineItems array", () => {
    expect(createQuoteSchema.safeParse({ ...validQuote, lineItems: [] }).success).toBe(true);
  });

  it("rejects a missing customerId", () => {
    const { customerId: _customerId, ...rest } = validQuote;
    expect(createQuoteSchema.safeParse(rest).success).toBe(false);
  });

  it("rejects a missing title", () => {
    expect(createQuoteSchema.safeParse({ ...validQuote, title: "" }).success).toBe(false);
  });

  it("rejects a discountPercent below 0", () => {
    expect(createQuoteSchema.safeParse({ ...validQuote, discountPercent: -5 }).success).toBe(false);
  });

  it("rejects a discountPercent above 100", () => {
    expect(createQuoteSchema.safeParse({ ...validQuote, discountPercent: 150 }).success).toBe(false);
  });

  it("rejects a line item with a negative quantity nested inside", () => {
    const result = createQuoteSchema.safeParse({
      ...validQuote,
      lineItems: [{ ...validLineItem, quantity: -1 }],
    });
    expect(result.success).toBe(false);
  });
});

describe("updateQuoteDraftSchema", () => {
  it("accepts input without a customerId", () => {
    const result = updateQuoteDraftSchema.safeParse({ title: "Nyt tag", lineItems: [] });
    expect(result.success).toBe(true);
  });

  it("still validates customerId when present", () => {
    const result = updateQuoteDraftSchema.safeParse({ customerId: -1, title: "Nyt tag", lineItems: [] });
    expect(result.success).toBe(false);
  });

  it("still rejects an out-of-range discountPercent", () => {
    const result = updateQuoteDraftSchema.safeParse({ title: "Nyt tag", lineItems: [], discountPercent: 101 });
    expect(result.success).toBe(false);
  });
});
