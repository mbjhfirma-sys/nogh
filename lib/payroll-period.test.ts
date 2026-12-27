import { describe, it, expect } from "vitest";
import { isValidDateString, isValidPeriod, resolvePayrollPeriod, defaultPayrollPeriod } from "./payroll-period";

describe("isValidDateString", () => {
  it("accepts a well-formed YYYY-MM-DD date", () => {
    expect(isValidDateString("2026-12-07")).toBe(true);
  });

  it("rejects an empty string", () => {
    expect(isValidDateString("")).toBe(false);
  });

  it("rejects a malformed string", () => {
    expect(isValidDateString("not-a-date")).toBe(false);
  });

  it("rejects a nonsense calendar date that Date would silently roll over", () => {
    expect(isValidDateString("2026-02-30")).toBe(false);
  });
});

describe("isValidPeriod", () => {
  it("accepts a well-formed, non-reversed range", () => {
    expect(isValidPeriod("2026-12-07", "2026-12-13")).toBe(true);
  });

  it("accepts a single-day range", () => {
    expect(isValidPeriod("2026-12-07", "2026-12-07")).toBe(true);
  });

  it("rejects a reversed range", () => {
    expect(isValidPeriod("2026-12-13", "2026-12-07")).toBe(false);
  });

  it("rejects when either date is malformed", () => {
    expect(isValidPeriod("", "2026-12-13")).toBe(false);
    expect(isValidPeriod("2026-12-07", "")).toBe(false);
  });
});

describe("resolvePayrollPeriod", () => {
  it("passes through a well-formed, non-reversed from/to", () => {
    expect(resolvePayrollPeriod("2026-12-07", "2026-12-13")).toEqual({ periodStart: "2026-12-07", periodEnd: "2026-12-13" });
  });

  it("falls back to the default last-full-week range when from/to is missing", () => {
    expect(resolvePayrollPeriod(undefined, undefined)).toEqual(defaultPayrollPeriod());
  });

  it("falls back to the default range when from/to is an empty string", () => {
    expect(resolvePayrollPeriod("", "")).toEqual(defaultPayrollPeriod());
  });

  it("falls back to the default range when from/to is malformed", () => {
    expect(resolvePayrollPeriod("not-a-date", "2026-12-13")).toEqual(defaultPayrollPeriod());
  });

  it("falls back to the default range when from is after to", () => {
    expect(resolvePayrollPeriod("2026-12-13", "2026-12-07")).toEqual(defaultPayrollPeriod());
  });
});
