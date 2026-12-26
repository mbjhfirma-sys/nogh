import { describe, it, expect } from "vitest";
import { copenhagenDateString, formatCopenhagenTime } from "@/lib/time";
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

  it.each(["2026-07-01", "2026-12-01"])("reads the follow-up date %s as the end of that day in Copenhagen", (date) => {
    const result = parseCreateInquiryInput(formDataFrom({ subject: "x", customerId: "3", followUpAt: date }));
    expect(result.success).toBe(true);
    if (result.success) {
      expect(copenhagenDateString(result.data.followUpAt!)).toBe(date);
      expect(formatCopenhagenTime(result.data.followUpAt!)).toBe("23:59");
    }
  });

  it("rejects an impossible follow-up date, and treats a blank one as not given", () => {
    const invalid = parseCreateInquiryInput(formDataFrom({ subject: "x", customerId: "3", followUpAt: "2026-02-31" }));
    expect(invalid.success).toBe(false);
    if (!invalid.success) expect(invalid.error.issues[0]?.message).toBe("Ugyldig opfølgningsdato");
    const blank = parseCreateInquiryInput(formDataFrom({ subject: "x", customerId: "3", followUpAt: "" }));
    expect(blank.success && blank.data.followUpAt).toBeUndefined();
  });

  it("accepts the four optional pipeline fields", () => {
    const result = parseCreateInquiryInput(
      formDataFrom({
        subject: "Nyt tag",
        customerId: "3",
        winProbabilityPercent: "60",
        expectedValueDkk: "85000",
        priority: "high",
        expectedCloseDate: "2027-03-01",
      })
    );
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.winProbabilityPercent).toBe(60);
      expect(result.data.expectedValueDkk).toBe(85000);
      expect(result.data.priority).toBe("high");
      expect(result.data.expectedCloseDate).toBe("2027-03-01");
    }
  });

  it("rejects a win probability outside 0-100", () => {
    const result = parseCreateInquiryInput(
      formDataFrom({ subject: "x", customerId: "3", winProbabilityPercent: "150" })
    );
    expect(result.success).toBe(false);
  });
});
