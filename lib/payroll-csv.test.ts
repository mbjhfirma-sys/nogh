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
    partiallyPaid: false,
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

  it("formats hours as comma-decimal, not HH:MM", () => {
    const csv = buildPayrollCsv([row({ totalNormalMinutes: 90, totalOvertimeMinutes: 150 })]);
    const fields = csv.split("\n")[1].split(";");

    expect(fields[1]).toBe("1,50");
    expect(fields[2]).toBe("2,50");
  });

  it("formats a genuinely non-round hours/rate/overhead/price as comma-decimal with 2-decimal precision", () => {
    // 37.25h (37h15m) at a non-round rate/overhead - proves hours aren't
    // rounded away to the point that hours * rate stops reconciling with
    // the displayed price, and that every numeric field uses "," not ".".
    const totalMinutes = 37 * 60 + 15; // 2235 minutes = 37.25h
    const hourlyCostRate = 212.5;
    const overheadPercent = 17.5;
    const totalCost = (totalMinutes / 60) * hourlyCostRate * (1 + overheadPercent / 100);
    const csv = buildPayrollCsv([row({ totalNormalMinutes: totalMinutes, totalOvertimeMinutes: 0, hourlyCostRate, overheadPercent, totalCost })]);
    const fields = csv.split("\n")[1].split(";");

    expect(fields[1]).toBe("37,25");
    expect(fields[3]).toBe("212,50");
    expect(fields[4]).toBe("17,50");
    expect(fields[5]).toBe(totalCost.toFixed(2).replace(".", ","));
    expect(fields.some((f) => f.includes("."))).toBe(false);
  });

  it("renders hourlyCostRate/overheadPercent/totalCost as empty CSV cells when null, not 0 or 0.00", () => {
    const csv = buildPayrollCsv([row({ hourlyCostRate: null, overheadPercent: null, totalCost: null })]);
    const fields = csv.split("\n")[1].split(";");

    expect(fields[3]).toBe("");
    expect(fields[4]).toBe("");
    expect(fields[5]).toBe("");
  });

  it("renders Udbetalt as Ja/Delvist/Nej from each row's alreadyPaid/partiallyPaid", () => {
    const csv = buildPayrollCsv([
      row({ userId: 1, name: "Betalt Bo", alreadyPaid: true, partiallyPaid: false }),
      row({ userId: 2, name: "Delvist Bo", alreadyPaid: false, partiallyPaid: true }),
      row({ userId: 3, name: "Ubetalt Bo", alreadyPaid: false, partiallyPaid: false }),
    ]);
    const lines = csv.split("\n");

    expect(lines[1].endsWith(";Ja")).toBe(true);
    expect(lines[2].endsWith(";Delvist")).toBe(true);
    expect(lines[3].endsWith(";Nej")).toBe(true);
  });

  it("returns just the header row for an empty rows array", () => {
    expect(buildPayrollCsv([])).toBe("Navn;Normaltimer;Overtimer;Timeløn;Overhead %;Samlet pris;Udbetalt");
  });

  it("prefixes a name starting with a formula-injection character with a leading apostrophe", () => {
    const csv = buildPayrollCsv([row({ name: "=SUM(A1:A10)" })]);
    const dataLine = csv.split("\n")[1];

    expect(dataLine.startsWith("'=SUM(A1:A10);")).toBe(true);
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
