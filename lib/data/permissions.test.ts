import { describe, it, expect } from "vitest";
import { hasPermission } from "./permissions";
import type { AppSession } from "./session";

function session(overrides: Partial<AppSession["user"]>): AppSession {
  return { user: { id: 1, organizationId: 1, role: "carpenter", permissionKeys: [], ...overrides } };
}

describe("hasPermission", () => {
  it("returns true for any key when session.user.role === 'owner', even with permissionKeys: []", () => {
    expect(hasPermission(session({ role: "owner", permissionKeys: [] }), "economy.view")).toBe(true);
  });

  it("returns false for a carpenter session with permissionKeys: [] and any key", () => {
    expect(hasPermission(session({ role: "carpenter", permissionKeys: [] }), "economy.view")).toBe(false);
  });

  it("returns true for a carpenter session whose permissionKeys includes the key being checked", () => {
    expect(hasPermission(session({ role: "carpenter", permissionKeys: ["economy.view"] }), "economy.view")).toBe(true);
  });

  it("returns false for a carpenter session whose permissionKeys includes a different key than the one being checked", () => {
    expect(hasPermission(session({ role: "carpenter", permissionKeys: ["hours.approve"] }), "economy.view")).toBe(false);
  });
});
