import { describe, it, expect } from "vitest";
import { parseCreateCustomerInput, parseUpdateCustomerInput } from "./validation";

function formDataFrom(values: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [key, value] of Object.entries(values)) fd.set(key, value);
  return fd;
}

describe("parseCreateCustomerInput", () => {
  it("accepts valid input", () => {
    const result = parseCreateCustomerInput(
      formDataFrom({
        type: "business",
        name: "Hansen Tømrer ApS",
        cvr: "12345678",
        email: "info@hansen.dk",
        phone: "20304050",
        discountPercent: "10",
        discountNote: "Fast kunde",
      })
    );
    expect(result.success).toBe(true);
  });

  it("accepts valid input with only the required fields", () => {
    const result = parseCreateCustomerInput(formDataFrom({ type: "private", name: "Mette Nielsen" }));
    expect(result.success).toBe(true);
  });

  it("rejects a missing name with the Danish message", () => {
    const result = parseCreateCustomerInput(formDataFrom({ type: "private", name: "" }));
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues[0]?.message).toBe("Navn er påkrævet");
  });

  it("rejects a malformed CVR with the Danish message", () => {
    const result = parseCreateCustomerInput(formDataFrom({ type: "business", name: "Hansen Tømrer ApS", cvr: "123" }));
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues[0]?.message).toBe("CVR skal være 8 cifre");
  });

  it("accepts an 8-digit CVR", () => {
    const result = parseCreateCustomerInput(
      formDataFrom({ type: "business", name: "Hansen Tømrer ApS", cvr: "12345678" })
    );
    expect(result.success).toBe(true);
  });

  it("rejects a malformed email with the Danish message", () => {
    const result = parseCreateCustomerInput(
      formDataFrom({ type: "private", name: "Mette Nielsen", email: "not-an-email" })
    );
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues[0]?.message).toBe("Ugyldig e-mailadresse");
  });

  it("rejects a discount percent outside 0-100", () => {
    const result = parseCreateCustomerInput(
      formDataFrom({ type: "private", name: "Mette Nielsen", discountPercent: "150" })
    );
    expect(result.success).toBe(false);
  });

  it("accepts a discount percent within range, plus a note", () => {
    const result = parseCreateCustomerInput(
      formDataFrom({ type: "private", name: "Mette Nielsen", discountPercent: "10", discountNote: "Fast kunde" })
    );
    expect(result.success).toBe(true);
  });
});

describe("parseUpdateCustomerInput", () => {
  it("maps submitted-but-blank fields to null, so the update clears them", () => {
    const result = parseUpdateCustomerInput(
      formDataFrom({ type: "business", name: "Hansen", cvr: "", email: "  ", phone: "", discountPercent: "", discountNote: "" })
    );
    expect(result.success && result.data).toEqual({
      type: "business",
      name: "Hansen",
      cvr: null,
      email: null,
      phone: null,
      discountPercent: null,
      discountNote: null,
    });
  });

  it("leaves fields absent from the form undefined, so the update doesn't touch them", () => {
    const result = parseUpdateCustomerInput(formDataFrom({ type: "business", name: "Hansen" }));
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.cvr).toBeUndefined();
      expect(result.data.discountPercent).toBeUndefined();
    }
  });

  it("still validates filled-in values, and keeps a discount of 0", () => {
    const base = { type: "business", name: "Hansen" };
    expect(parseUpdateCustomerInput(formDataFrom({ ...base, cvr: "123" })).success).toBe(false);
    expect(parseUpdateCustomerInput(formDataFrom({ ...base, email: "nope" })).success).toBe(false);
    expect(parseUpdateCustomerInput(formDataFrom({ ...base, discountPercent: "101" })).success).toBe(false);
    const zero = parseUpdateCustomerInput(formDataFrom({ ...base, discountPercent: "0" }));
    expect(zero.success && zero.data.discountPercent).toBe(0);
  });
});
