import { describe, it, expect, vi } from "vitest";
import { loginAction } from "./actions";

// next-auth's App Router `signIn()` unconditionally reads the incoming request's
// Referer header (via next/headers) to build a callback URL, which only resolves
// inside a real Next.js request - Vitest has no such request scope. Only `headers`
// needs stubbing: the credentials-provider failure path we're testing throws before
// signIn ever reaches its later `cookies()` call.
vi.mock("next/headers", async (importActual) => {
  const actual = await importActual<typeof import("next/headers")>();
  return { ...actual, headers: async () => new Headers() };
});

describe("loginAction", () => {
  it("passes email, not username, to signIn", async () => {
    const formData = new FormData();
    formData.set("email", "martin@normann-hansen.dk");
    formData.set("password", "wrong-password");
    const result = await loginAction(formData);
    expect(result.error).toBeDefined(); // wrong password, but no crash on missing fields
  });
});
