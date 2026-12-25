import { describe, it, expect } from "vitest";
import { parseCreateAccountInput } from "./validation";

const validInput = {
  companyName: "Testfirma ApS",
  cvr: "12345678",
  address: "Testvej 1",
  postalCode: "8000",
  city: "Aarhus C",
  name: "Test Owner",
  email: "Test@Example.com",
  password: "super-secret-1",
  acceptedTerms: true,
};

describe("parseCreateAccountInput", () => {
  it("accepts a fully filled-in valid input and lowercases the email", () => {
    const result = parseCreateAccountInput(validInput);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.email).toBe("test@example.com");
    }
  });

  it("accepts optional company fields left blank", () => {
    const result = parseCreateAccountInput({
      ...validInput,
      cvr: "",
      address: "",
      postalCode: "",
      city: "",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.cvr).toBeUndefined();
      expect(result.data.address).toBeUndefined();
    }
  });

  it("rejects a missing company name", () => {
    const result = parseCreateAccountInput({ ...validInput, companyName: "" });
    expect(result.success).toBe(false);
  });

  it("rejects a malformed CVR", () => {
    const result = parseCreateAccountInput({ ...validInput, cvr: "123" });
    expect(result.success).toBe(false);
  });

  it("rejects a malformed postal code", () => {
    const result = parseCreateAccountInput({ ...validInput, postalCode: "AB" });
    expect(result.success).toBe(false);
  });

  it("rejects an invalid email", () => {
    const result = parseCreateAccountInput({ ...validInput, email: "not-an-email" });
    expect(result.success).toBe(false);
  });

  it("rejects a short password", () => {
    const result = parseCreateAccountInput({ ...validInput, password: "short" });
    expect(result.success).toBe(false);
  });

  it("rejects when terms are not accepted", () => {
    const result = parseCreateAccountInput({ ...validInput, acceptedTerms: false });
    expect(result.success).toBe(false);
  });
});
