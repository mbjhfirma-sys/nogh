import { auth } from "@/auth";
import { db } from "@/db";
import { organizations } from "@/db/schema";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { resolveSlugFromHost } from "@/lib/tenant-host";

const OWNER_PREFIXES = [
  "/dashboard",
  "/kalender",
  "/projekter",
  "/medarbejdere",
  "/timer",
  "/materialer",
  "/indstillinger",
  "/beskeder",
  "/kunder",
  "/henvendelser",
  // Covers the owner-only quote list (/tilbud) and its create/edit routes
  // (/tilbud/ny, /tilbud/[id], Task 11). The public, unauthenticated
  // accept/reject page lives at the distinct top-level /tilbud-svar/[token]
  // path instead (Task 13) - it shares no prefix with /tilbud at all, so it
  // needs its own carve-out in the `!req.auth` check below rather than any
  // entry in this array.
  "/tilbud",
];
const CARPENTER_PREFIXES = [
  "/hjem",
  "/mit-kalender",
  "/mine-projekter",
  "/mine-timer",
  "/mine-materialer",
  "/mine-beskeder",
  "/mine-kontakter",
  "/mine-indstillinger",
];
// Public marketing pages - no session required. "/" is exact (the landing
// page itself redirects an already-logged-in visitor onward), "/priser" has
// no sub-routes, "/opret-konto" is a prefix in case the signup flow grows
// into multiple steps (e.g. /opret-konto/bekraeft).
const PUBLIC_PATHS = ["/", "/priser"];
const PUBLIC_PREFIXES = ["/opret-konto"];

// Prefix match with a segment boundary, not a bare startsWith: without the
// exact-or-followed-by-"/" check, "/tilbud-svar/[token]" (Task 13's public
// page) would itself match the "/tilbud" entry below by plain substring,
// and an authenticated carpenter would get redirected away from it by the
// owner-role check further down - the very collision this whole prefix
// array exists to avoid.
function matchesPrefix(pathname: string, prefixes: string[]): boolean {
  return prefixes.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

export default auth(async (req) => {
  // Subdomain-to-organization resolution. A null slug means a no-tenant host
  // (bare domain, www, localhost) - fall through to the existing pathname
  // logic completely unchanged, using the request's original headers as-is.
  // A non-null slug must match a real organization or the request 404s
  // before any of the pathname/auth logic below ever runs.
  const slug = resolveSlugFromHost(req.headers.get("host"));
  let requestHeaders = req.headers;
  if (slug !== null) {
    const [org] = await db.select({ slug: organizations.slug }).from(organizations).where(eq(organizations.slug, slug)).limit(1);
    if (!org) {
      return new NextResponse(null, { status: 404 });
    }
    requestHeaders = new Headers(req.headers);
    requestHeaders.set("x-org-slug", org.slug);
  }

  const { pathname } = req.nextUrl;
  const isOwnerRoute = matchesPrefix(pathname, OWNER_PREFIXES);
  const isCarpenterRoute = matchesPrefix(pathname, CARPENTER_PREFIXES);
  const isPublicRoute = PUBLIC_PATHS.includes(pathname) || matchesPrefix(pathname, PUBLIC_PREFIXES);

  if (!req.auth) {
    if (pathname === "/login") return NextResponse.next({ request: { headers: requestHeaders } });
    // Genuinely public, unauthenticated customer-facing accept/reject page
    // (Task 13) and its /pdf sub-route - both live under this one prefix,
    // so a single startsWith check covers both. Structurally mirrors the
    // "/login" special case right above: an early return that takes
    // priority over the redirect-to-login below.
    if (pathname.startsWith("/tilbud-svar/")) return NextResponse.next({ request: { headers: requestHeaders } });
    if (isPublicRoute) return NextResponse.next({ request: { headers: requestHeaders } });
    return NextResponse.redirect(new URL("/login", req.url));
  }

  if (isOwnerRoute && req.auth.user.role !== "owner") {
    return NextResponse.redirect(new URL("/hjem", req.url));
  }

  if (isCarpenterRoute && req.auth.user.role !== "carpenter") {
    return NextResponse.redirect(new URL("/dashboard", req.url));
  }

  return NextResponse.next({ request: { headers: requestHeaders } });
});

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|icon.svg|logo.svg).*)"],
};
