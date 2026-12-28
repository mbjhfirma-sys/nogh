import { describe, it, expect, vi } from "vitest";

// auth.ts's exported `auth` is next-auth v5's dual-purpose function: called
// with a handler, it wraps that handler as Next.js middleware. Mocking it as
// an identity function here makes middleware.ts's default export exactly
// the inner (req) => {...} handler itself, so it can be called directly with
// a constructed fake request - no real NextAuth request/response cycle
// needed. Same "export the thing so it's unit-testable without a full
// request cycle" idea auth.ts's own authorize() doc comment describes.
vi.mock("@/auth", () => ({ auth: (handler: unknown) => handler }));

// Mirrors the db.select().from(organizations).where(...).limit(1) chain
// used elsewhere (e.g. lib/data/organizations.ts) - each link returns an
// object exposing the next link, with `limit` resolving to whatever row
// array the current test configured via `mockOrgRows`.
let mockOrgRows: Array<{ slug: string }> = [];
vi.mock("@/db", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => ({
          limit: () => Promise.resolve(mockOrgRows),
        }),
      }),
    }),
  },
}));

type FakeAuth = { user: { role: "owner" | "carpenter" } } | null;
type FakeHeaders = { host?: string };

function fakeRequest(pathname: string, auth: FakeAuth, headers: FakeHeaders = {}) {
  // A real Headers instance, not a stub: middleware.ts's subdomain-resolution
  // code path hands req.headers to `new Headers(req.headers)` to clone it
  // before mutating, and NextResponse.next({ request: { headers } }) throws
  // unless that value is `instanceof Headers`.
  const h = new Headers();
  if (headers.host) h.set("host", headers.host);
  return {
    nextUrl: new URL(`http://localhost:3000${pathname}`),
    auth,
    url: `http://localhost:3000${pathname}`,
    headers: h,
  };
}

async function callMiddleware(
  pathname: string,
  auth: FakeAuth,
  headers: FakeHeaders = {},
  orgRows: Array<{ slug: string }> = []
) {
  mockOrgRows = orgRows;
  const middleware = (await import("./middleware")).default as unknown as (
    req: ReturnType<typeof fakeRequest>
  ) => { status: number; headers: Headers };
  return middleware(fakeRequest(pathname, auth, headers));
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

    it("is let through to /qa-underskrift/[token] without a redirect", async () => {
      const res = await callMiddleware("/qa-underskrift/abc123", null);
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

describe("subdomain resolution", () => {
  it("passes through unchanged on the bare domain", async () => {
    const res = await callMiddleware("/login", null, { host: "simpledesk.dk" });
    expect(res.status).toBe(200);
  });

  it("404s on a subdomain matching no organization", async () => {
    const res = await callMiddleware("/login", null, { host: "ghost.simpledesk.dk" }, []);
    expect(res.status).toBe(404);
  });

  it("passes through and sets x-org-slug for a known subdomain", async () => {
    const res = await callMiddleware("/login", null, { host: "acme.simpledesk.dk" }, [{ slug: "acme" }]);
    expect(res.status).toBe(200);
    expect(res.headers.get("x-middleware-request-x-org-slug")).toBe("acme");
  });

  it("strips a forged inbound x-org-slug header on the bare domain", async () => {
    const h = new Headers();
    h.set("host", "simpledesk.dk");
    h.set("x-org-slug", "evil");
    const middleware = (await import("./middleware")).default as unknown as (req: {
      nextUrl: URL;
      auth: FakeAuth;
      url: string;
      headers: Headers;
    }) => { status: number; headers: Headers };
    mockOrgRows = [];
    const res = await middleware({
      nextUrl: new URL("http://localhost:3000/login"),
      auth: null,
      url: "http://localhost:3000/login",
      headers: h,
    });
    expect(res.headers.get("x-middleware-request-x-org-slug")).toBeNull();
  });

  it("redirects an unauthenticated /opret-konto visit on a resolved tenant subdomain to the bare domain", async () => {
    const res = await callMiddleware("/opret-konto", null, { host: "acme.simpledesk.dk" }, [{ slug: "acme" }]);
    expect(res.status).toBeGreaterThanOrEqual(300);
    expect(res.status).toBeLessThan(400);
    expect(res.headers.get("location")).toBe("http://simpledesk.dk/opret-konto");
  });

  it("preserves a sub-path and query string when redirecting /opret-konto off a tenant subdomain", async () => {
    const res = await callMiddleware("/opret-konto/bekraeft?ref=abc", null, { host: "acme.simpledesk.dk" }, [
      { slug: "acme" },
    ]);
    expect(res.headers.get("location")).toBe("http://simpledesk.dk/opret-konto/bekraeft?ref=abc");
  });

  it("does not redirect / or /priser away from a resolved tenant subdomain", async () => {
    const home = await callMiddleware("/", null, { host: "acme.simpledesk.dk" }, [{ slug: "acme" }]);
    expect(home.status).toBe(200);
    expect(home.headers.get("location")).toBeNull();

    const priser = await callMiddleware("/priser", null, { host: "acme.simpledesk.dk" }, [{ slug: "acme" }]);
    expect(priser.status).toBe(200);
    expect(priser.headers.get("location")).toBeNull();
  });
});

describe("middleware config matcher", () => {
  it("does not exclude /login from the matcher (regression: a prior bug excluded it entirely)", async () => {
    const { config } = await import("./middleware");
    for (const pattern of config.matcher) {
      expect(pattern).not.toContain("login");
    }
  });

  it("excludes offline.html from the matcher, same as manifest.json and sw.js", async () => {
    const { config } = await import("./middleware");
    for (const pattern of config.matcher) {
      expect(pattern).toContain("offline.html");
    }
  });
});
