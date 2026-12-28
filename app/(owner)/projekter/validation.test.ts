import { describe, it, expect } from "vitest";
import {
  parseCreateProjectInput,
  parseUpdateProjectInput,
  parseUpdateProjectTargetInput,
  parseCreateExtraWorkCaseInput,
  parseUpdateExtraWorkCaseLocationInput,
} from "./validation";

function formDataFrom(values: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [key, value] of Object.entries(values)) fd.set(key, value);
  return fd;
}

describe("parseCreateProjectInput", () => {
  it("accepts valid input", () => {
    const result = parseCreateProjectInput(formDataFrom({ name: "Nyt tag", address: "Strandvej 42" }));
    expect(result.success).toBe(true);
  });

  it("rejects a missing name", () => {
    const result = parseCreateProjectInput(formDataFrom({ address: "Strandvej 42" }));
    expect(result.success).toBe(false);
  });

  it("rejects a missing address", () => {
    const result = parseCreateProjectInput(formDataFrom({ name: "Nyt tag" }));
    expect(result.success).toBe(false);
  });

  it("allows a missing address for a phase (it inherits the parent's)", () => {
    const result = parseCreateProjectInput(formDataFrom({ name: "Etape 1", parentProjectId: "1" }));
    expect(result.success).toBe(true);
  });

  it("accepts optional numeric customerId and customerAddressId", () => {
    const result = parseCreateProjectInput(
      formDataFrom({ name: "Nyt tag", address: "Strandvej 42", customerId: "3", customerAddressId: "7" }),
    );
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.customerId).toBe(3);
      expect(result.data.customerAddressId).toBe(7);
    }
  });

  it("leaves customerId and customerAddressId undefined when absent", () => {
    const result = parseCreateProjectInput(formDataFrom({ name: "Nyt tag", address: "Strandvej 42" }));
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.customerId).toBeUndefined();
      expect(result.data.customerAddressId).toBeUndefined();
    }
  });
});

describe("parseUpdateProjectTargetInput", () => {
  it("accepts a whole-hours target", () => {
    const result = parseUpdateProjectTargetInput(formDataFrom({ targetHours: "200" }));
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.targetHours).toBe(200);
  });

  it("accepts a fractional-hours target", () => {
    const result = parseUpdateProjectTargetInput(formDataFrom({ targetHours: "199.5" }));
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.targetHours).toBe(199.5);
  });

  it("treats an empty value as clearing the target (null)", () => {
    const result = parseUpdateProjectTargetInput(formDataFrom({ targetHours: "" }));
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.targetHours).toBeNull();
  });

  it("rejects a negative target", () => {
    const result = parseUpdateProjectTargetInput(formDataFrom({ targetHours: "-5" }));
    expect(result.success).toBe(false);
  });

  it("rejects a zero target (use an empty value to clear the target instead; 0 would divide by zero downstream)", () => {
    const result = parseUpdateProjectTargetInput(formDataFrom({ targetHours: "0" }));
    expect(result.success).toBe(false);
  });

  it("rejects a non-numeric target", () => {
    const result = parseUpdateProjectTargetInput(formDataFrom({ targetHours: "abc" }));
    expect(result.success).toBe(false);
  });
});

describe("parseCreateExtraWorkCaseInput", () => {
  it("coerces repeated tagProjectIds fields into a number array", () => {
    const fd = formDataFrom({ projectId: "5", title: "BLOK A & B" });
    fd.append("tagProjectIds", "6");
    fd.append("tagProjectIds", "7");
    const result = parseCreateExtraWorkCaseInput(fd);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.tagProjectIds).toEqual([6, 7]);
  });

  it("defaults tagProjectIds to an empty array when the field is absent", () => {
    const result = parseCreateExtraWorkCaseInput(formDataFrom({ projectId: "5", title: "Solo" }));
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.tagProjectIds).toEqual([]);
  });
});

describe("parseUpdateExtraWorkCaseLocationInput", () => {
  it("accepts a new primary project and repeated tagProjectIds fields", () => {
    const fd = formDataFrom({ newProjectId: "8" });
    fd.append("tagProjectIds", "9");
    const result = parseUpdateExtraWorkCaseLocationInput(fd);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.newProjectId).toBe(8);
      expect(result.data.tagProjectIds).toEqual([9]);
    }
  });

  it("rejects a missing newProjectId", () => {
    const result = parseUpdateExtraWorkCaseLocationInput(new FormData());
    expect(result.success).toBe(false);
  });
});

describe("parseUpdateProjectInput", () => {
  const base = { name: "Nyt tag", address: "Strandvej 42" };

  it("maps \"Ingen\" in the customer and address selects to null, so the update unlinks them", () => {
    const result = parseUpdateProjectInput(formDataFrom({ ...base, customerId: "", customerAddressId: "" }));
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.customerId).toBeNull();
      expect(result.data.customerAddressId).toBeNull();
    }
  });

  it("leaves selects that weren't submitted (not rendered, or disabled) undefined", () => {
    const result = parseUpdateProjectInput(formDataFrom(base));
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.customerId).toBeUndefined();
      expect(result.data.customerAddressId).toBeUndefined();
    }
  });

  it("coerces chosen ids to numbers", () => {
    const result = parseUpdateProjectInput(formDataFrom({ ...base, customerId: "3", customerAddressId: "7" }));
    expect(result.success && result.data).toMatchObject({ customerId: 3, customerAddressId: 7 });
  });

  it("maps a blank description/startDate/endDate to null, so the update clears them", () => {
    const result = parseUpdateProjectInput(
      formDataFrom({ ...base, description: "", startDate: "", endDate: "" }),
    );
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.description).toBeNull();
      expect(result.data.startDate).toBeNull();
      expect(result.data.endDate).toBeNull();
    }
  });

  it("leaves description/startDate/endDate undefined when they aren't submitted at all", () => {
    const result = parseUpdateProjectInput(formDataFrom(base));
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.description).toBeUndefined();
      expect(result.data.startDate).toBeUndefined();
      expect(result.data.endDate).toBeUndefined();
    }
  });

  it("keeps a non-blank description/startDate/endDate as submitted", () => {
    const result = parseUpdateProjectInput(
      formDataFrom({ ...base, description: "Ny beskrivelse", startDate: "2026-01-01", endDate: "2026-06-30" }),
    );
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.description).toBe("Ny beskrivelse");
      expect(result.data.startDate).toBe("2026-01-01");
      expect(result.data.endDate).toBe("2026-06-30");
    }
  });
});
