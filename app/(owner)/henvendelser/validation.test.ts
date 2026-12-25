import { describe, it, expect } from "vitest";
import { parseCreateInquiryInput } from "./validation";

function formDataFrom(values: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [key, value] of Object.entries(values)) fd.set(key, value);
  return fd;
}

describe("parseCreateInquiryInput", () => {
  it("accepts valid input linked to an existing customer", () => {
    const result = parseCreateInquiryInput(formDataFrom({ subject: "Tilbud på tilbygning", customerId: "3" }));
    expect(result.success).toBe(true);
  });

  it("accepts valid input with free-text contact details and no customer", () => {
    const result = parseCreateInquiryInput(
      formDataFrom({ subject: "Tagreparation", contactName: "Jens Hansen", contactEmail: "jens@example.dk" })
    );
    expect(result.success).toBe(true);
  });

  it("rejects a missing subject", () => {
    const result = parseCreateInquiryInput(formDataFrom({ customerId: "3" }));
    expect(result.success).toBe(false);
  });

  it("rejects an inquiry with neither a customerId nor any contact field, with a clear Danish message", () => {
    const result = parseCreateInquiryInput(formDataFrom({ subject: "Køkkenrenovering" }));
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues[0]?.message).toBe("Angiv en kunde eller kontaktoplysninger");
  });
});
