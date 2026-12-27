import { describe, it, expect } from "vitest";
import { computeNormalOvertimeSplit } from "./payroll-split";

const TARGET = 37 * 60; // 37h weekly target, in minutes

describe("computeNormalOvertimeSplit", () => {
  it("splits a single week's total into normal/overtime against the target", () => {
    const result = computeNormalOvertimeSplit(new Map([["2026-12-21", 45 * 60]]), TARGET);
    expect(result).toEqual([{ weekStart: "2026-12-21", normalMinutes: 37 * 60, overtimeMinutes: 8 * 60 }]);
  });

  it("judges each week in a multi-week map independently, not summed first", () => {
    // { week1: 50h, week2: 20h } against a 37h target must report week1
    // overtime=13h, week2 overtime=0h - never averaged to 35h/no overtime.
    const result = computeNormalOvertimeSplit(
      new Map([
        ["2026-12-07", 50 * 60],
        ["2026-12-14", 20 * 60],
      ]),
      TARGET
    );
    expect(result).toEqual([
      { weekStart: "2026-12-07", normalMinutes: 37 * 60, overtimeMinutes: 13 * 60 },
      { weekStart: "2026-12-14", normalMinutes: 20 * 60, overtimeMinutes: 0 },
    ]);
  });

  it("returns overtimeMinutes 0 and normalMinutes = total when under target", () => {
    const result = computeNormalOvertimeSplit(new Map([["2026-12-21", 30 * 60]]), TARGET);
    expect(result).toEqual([{ weekStart: "2026-12-21", normalMinutes: 30 * 60, overtimeMinutes: 0 }]);
  });
});
