import { describe, it, expect } from "vitest";
import type { AppSession } from "./session";

describe("AppSession", () => {
  it("has an organizationId on user", () => {
    const session: AppSession = {
      user: { id: 1, role: "owner", organizationId: 7 },
    };
    expect(session.user.organizationId).toBe(7);
  });
});
