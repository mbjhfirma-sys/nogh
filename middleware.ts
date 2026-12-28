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
  "/loeneksport",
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
  // Owner-only invoice dashboard/generation/detail (Task 6). The public,
  // unauthenticated customer-facing invoice page lives at the distinct
  // top-level /faktura-svar/[token] path instead (Task 4) - same no-shared-
  // prefix relationship as /tilbud vs. /tilbud-svar above.
  "/fakturaer",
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
  // Always clone and strip any inbound client-supplied x-org-slug header
  // before any resolution happens, regardless of whether a tenant is later
  // resolved - otherwise a client sending its own x-org-slug on a request to
  // a no-tenant host would have that forged value survive all the way to the
  // Server Component layer.
  const requestHeaders = new Headers(req.headers);
  requestHeaders.delete("x-org-slug");

  // Subdomain-to-organization resolution. A null slug means a no-tenant host
  // (bare domain, www, localhost) - fall through to the existing pathname
  // logic completely unchanged. A non-null slug must match a real
  // organization or the request 404s before any of the pathname/auth logic
  // below ever runs.
  const slug = resolveSlugFromHost(requestHeaders.get("host"));
  if (slug !== null) {
    const [org] = await db.select({ slug: organizations.slug }).from(organizations).where(eq(organizations.slug, slug)).limit(1);
    if (!org) {
      return new NextResponse(null, { status: 404 });
    }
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
    // Same genuinely public carve-out, for the QA report e-signature page
    // (Task 3 of the qa-upgrade plan) - a different top-level prefix, same
    // token-is-the-only-auth shape as /tilbud-svar/ above.
    if (pathname.startsWith("/qa-underskrift/")) return NextResponse.next({ request: { headers: requestHeaders } });
    // Same genuinely public carve-out, for the customer-facing invoice page
    // (Phase H Task 4) - a different top-level prefix, same
    // token-is-the-only-auth shape as /tilbud-svar/ above.
    if (pathname.startsWith("/faktura-svar/")) return NextResponse.next({ request: { headers: requestHeaders } });
    // A resolved tenant subdomain must never serve /opret-konto: signUpAction
    // calls signIn() with no explicit request override, so NextAuth forwards
    // the ambient Host header, and auth.ts's authorize() then compares the
    // brand-new user's organization against whatever tenant that subdomain
    // resolves to - almost always a *different*, pre-existing organization -
    // and rejects every login the new user makes forever after. Redirect to
    // the same path on the bare domain instead of letting the form render.
    // Built from the literal Host header (not req.nextUrl), since behind a
    // proxy req.nextUrl's own host does not necessarily reflect it.
    if (slug !== null && matchesPrefix(pathname, PUBLIC_PREFIXES)) {
      const host = requestHeaders.get("host") ?? "";
      const bareHost = host.startsWith(`${slug}.`) ? host.slice(`${slug}.`.length) : host;
      const bareUrl = new URL(`${req.nextUrl.pathname}${req.nextUrl.search}`, `${req.nextUrl.protocol}//${bareHost}`);
      return NextResponse.redirect(bareUrl);
    }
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
  // manifest.json and sw.js must be excluded too: a browser fetches
  // <link rel="manifest"> and registers the service worker via plain,
  // unauthenticated-by-default requests even on the same origin. Without
  // this, both got redirected to /login (login-page HTML instead of the
  // real manifest JSON / SW script), so beforeinstallprompt could never
  // fire and the SW never registered - the whole PWA-installability
  // feature was silently non-functional. offline.html needs the same
  // exclusion: the SW precaches it on install, which can happen while
  // logged out (e.g. an update check on /login) - without this, that
  // fetch gets redirected to /login and the offline fallback itself ends
  // up precached as the wrong page.
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|icon.svg|logo.svg|manifest.json|sw.js|offline.html).*)"],
};
