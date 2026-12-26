import { describe, it, expect } from "vitest";
import { isRateLimited, registerSubmission } from "./public-inquiry-rate-limit";

describe("public-inquiry-rate-limit", () => {
  it("allows submissions under the threshold, then blocks", () => {
    for (let i = 0; i < 5; i++) {
      expect(isRateLimited("1.2.3.4")).toBe(false);
      registerSubmission("1.2.3.4");
    }
    expect(isRateLimited("1.2.3.4")).toBe(true);
  });

  it("tracks each IP independently", () => {
    for (let i = 0; i < 5; i++) registerSubmission("9.9.9.9");
    expect(isRateLimited("9.9.9.9")).toBe(true);
    expect(isRateLimited("8.8.8.8")).toBe(false);
  });
});
