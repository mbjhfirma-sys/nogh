import { describe, it, expect, vi } from "vitest";

// auth.ts's exported `auth` is next-auth v5's dual-purpose function: called
// with a handler, it wraps that handler as Next.js middleware. Mocking it as
// an identity function here makes middleware.ts's default export exactly
// the inner (req) => {...} handler itself, so it can be called directly with
// a constructed fake request - no real NextAuth request/response cycle
// needed. Same "export the thing so it's unit-testable without a full
// request cycle" idea auth.ts's own authorize() doc comment describes.
vi.mock("@/auth", () => ({ auth: (handler: unknown) => handler }));

type FakeAuth = { user: { role: "owner" | "carpenter" } } | null;

function fakeRequest(pathname: string, auth: FakeAuth) {
  return {
    nextUrl: new URL(`http://localhost:3000${pathname}`),
    auth,
    url: `http://localhost:3000${pathname}`,
  };
}

async function callMiddleware(pathname: string, auth: FakeAuth) {
  const middleware = (await import("./middleware")).default as unknown as (
    req: ReturnType<typeof fakeRequest>
  ) => { status: number; headers: Headers };
  return middleware(fakeRequest(pathname, auth));
}

describe("middleware", () => {
  describe("unauthenticated visitor", () => {
    it("is let through to /tilbud-svar/[token] without a redirect", async () => {
      const res = await callMiddleware("/tilbud-svar/abc123", null);
      expect(res.status).toBe(200);
      expect(res.headers.get("location")).toBeNull();
    });

    it("is let through to /tilbud-svar/[token]/pdf without a redirect", async () => {
      const res = await callMiddleware("/tilbud-svar/abc123/pdf", null);
      expect(res.status).toBe(200);
      expect(res.headers.get("location")).toBeNull();
    });

    it("is redirected to /login for the owner quote list /tilbud", async () => {
      const res = await callMiddleware("/tilbud", null);
      expect(res.headers.get("location")).toBe("http://localhost:3000/login");
    });

    it("is redirected to /login for the owner create route /tilbud/ny", async () => {
      const res = await callMiddleware("/tilbud/ny", null);
      expect(res.headers.get("location")).toBe("http://localhost:3000/login");
    });

    it("is redirected to /login for the owner detail route /tilbud/123", async () => {
      const res = await callMiddleware("/tilbud/123", null);
      expect(res.headers.get("location")).toBe("http://localhost:3000/login");
    });

    it("is redirected to /login for any other protected path", async () => {
      const res = await callMiddleware("/dashboard", null);
      expect(res.headers.get("location")).toBe("http://localhost:3000/login");
    });

    it("is let through to /login itself", async () => {
      const res = await callMiddleware("/login", null);
      expect(res.status).toBe(200);
      expect(res.headers.get("location")).toBeNull();
    });
  });

  describe("authenticated owner", () => {
    it("can still reach /tilbud-svar/[token]", async () => {
      const res = await callMiddleware("/tilbud-svar/abc123", { user: { role: "owner" } });
      expect(res.status).toBe(200);
      expect(res.headers.get("location")).toBeNull();
    });

    it("can reach the owner quote list /tilbud", async () => {
      const res = await callMiddleware("/tilbud", { user: { role: "owner" } });
      expect(res.status).toBe(200);
      expect(res.headers.get("location")).toBeNull();
    });
  });

  describe("authenticated carpenter", () => {
    it("is redirected away from the owner quote list /tilbud", async () => {
      const res = await callMiddleware("/tilbud", { user: { role: "carpenter" } });
      expect(res.headers.get("location")).toBe("http://localhost:3000/hjem");
    });

    it("can still reach /tilbud-svar/[token] (no role check applies to it)", async () => {
      const res = await callMiddleware("/tilbud-svar/abc123", { user: { role: "carpenter" } });
      expect(res.status).toBe(200);
      expect(res.headers.get("location")).toBeNull();
    });
  });
});
