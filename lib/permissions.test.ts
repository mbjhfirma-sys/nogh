import { describe, it, expect } from "vitest";
import { PERMISSION_KEYS } from "@/lib/permissions";

describe("PERMISSION_KEYS", () => {
  it("includes economy.view as a boolean (null-scope) permission", () => {
    const entry = PERMISSION_KEYS.find((p) => p.key === "economy.view");
    expect(entry).toBeDefined();
    expect(entry?.scope).toBeNull();
  });

  it("has unique keys", () => {
    const keys = PERMISSION_KEYS.map((p) => p.key);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
