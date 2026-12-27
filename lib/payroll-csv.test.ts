import { describe, it, expect } from "vitest";
import { buildPayrollCsv } from "./payroll-csv";
import type { PayrollReportRow } from "@/lib/data/payroll";

function row(overrides: Partial<PayrollReportRow> = {}): PayrollReportRow {
  return {
    userId: 1,
    name: "Jens Hansen",
    weeks: [],
    totalNormalMinutes: 37 * 60,
    totalOvertimeMinutes: 0,
    hourlyCostRate: 185,
    overheadPercent: 15,
    totalCost: 7066.25,
    alreadyPaid: false,
    ...overrides,
  };
}

describe("buildPayrollCsv", () => {
  it("builds a CSV with a header row and one data row per person", () => {
    const csv = buildPayrollCsv([row({ userId: 1, name: "Jens Hansen" }), row({ userId: 2, name: "Lars Nielsen" })]);
    const lines = csv.split("\n");

    expect(lines[0]).toBe("Navn;Normaltimer;Overtimer;Timeløn;Overhead %;Samlet pris;Udbetalt");
    expect(lines).toHaveLength(3);
    expect(lines[1]).toContain("Jens Hansen");
    expect(lines[2]).toContain("Lars Nielsen");
  });

  it("formats hours as decimal, not HH:MM", () => {
    const csv = buildPayrollCsv([row({ totalNormalMinutes: 90, totalOvertimeMinutes: 150 })]);
    const fields = csv.split("\n")[1].split(";");

    expect(fields[1]).toBe("1.5");
    expect(fields[2]).toBe("2.5");
  });

  it("renders Udbetalt as Ja/Nej from each row's alreadyPaid", () => {
    const csv = buildPayrollCsv([row({ userId: 1, name: "Betalt Bo", alreadyPaid: true }), row({ userId: 2, name: "Ubetalt Bo", alreadyPaid: false })]);
    const lines = csv.split("\n");

    expect(lines[1].endsWith(";Ja")).toBe(true);
    expect(lines[2].endsWith(";Nej")).toBe(true);
  });

  it("returns just the header row for an empty rows array", () => {
    expect(buildPayrollCsv([])).toBe("Navn;Normaltimer;Overtimer;Timeløn;Overhead %;Samlet pris;Udbetalt");
  });

  it("quotes a name containing a semicolon so it isn't mistaken for an extra column", () => {
    const csv = buildPayrollCsv([row({ name: "Jensen; Søn" })]);
    const dataLine = csv.split("\n")[1];

    // Wrapped in quotes and immediately followed by the real column
    // delimiter - any RFC 4180-aware parser reads this as one field, not
    // two. (A plain .split(";") can't prove this either way, since it
    // doesn't understand quoting at all - quoted or not, it breaks on
    // every ";" - so the check has to be on the literal quoted form.)
    expect(dataLine.startsWith('"Jensen; Søn";')).toBe(true);
  });

  it("doubles embedded double-quote characters when quoting a field", () => {
    const csv = buildPayrollCsv([row({ name: 'Jens "Store" Hansen' })]);
    const dataLine = csv.split("\n")[1];

    expect(dataLine.startsWith('"Jens ""Store"" Hansen";')).toBe(true);
  });
});
