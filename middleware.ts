import { auth } from "@/auth";
import { NextResponse } from "next/server";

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
  // Covers the owner-only quote list (/tilbud) and its future create/edit
  // routes (/tilbud/ny, /tilbud/[id], Task 11). Task 13 will add a public,
  // unauthenticated /tilbud/[token] accept/reject page under this same
  // prefix - that route must NOT end up gated behind login. This array only
  // controls the *wrong-role* redirect below (owner prefix -> redirect a
  // non-owner to /hjem); it does nothing for an unauthenticated visitor,
  // who is already redirected to /login by the `!req.auth` check above
  // regardless of OWNER_PREFIXES, since that check currently has no
  // exception for any path other than exactly "/login". So adding /tilbud
  // here is necessary but not sufficient for Task 13: making /tilbud/[token]
  // actually public will require that check itself to gain a public-path
  // carve-out (checked and returned early, same way "/login" is handled
  // above) that takes priority over both this redirect and the auth
  // requirement - not something addressable by changing how this array is
  // matched.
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

export default auth((req) => {
  const { pathname } = req.nextUrl;
  const isOwnerRoute = OWNER_PREFIXES.some((p) => pathname.startsWith(p));
  const isCarpenterRoute = CARPENTER_PREFIXES.some((p) => pathname.startsWith(p));

  if (!req.auth) {
    if (pathname === "/login") return NextResponse.next();
    return NextResponse.redirect(new URL("/login", req.url));
  }

  if (isOwnerRoute && req.auth.user.role !== "owner") {
    return NextResponse.redirect(new URL("/hjem", req.url));
  }

  if (isCarpenterRoute && req.auth.user.role !== "carpenter") {
    return NextResponse.redirect(new URL("/dashboard", req.url));
  }

  return NextResponse.next();
});

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|icon.svg|logo.svg|login).*)"],
};
