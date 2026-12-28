// PWA shell service worker: makes the app installable, takes control of
// the page, and - from this version on - caches the app shell so a fully
// offline cold start (closed app, or a hard reload with no connection) can
// still open a previously-visited page instead of failing outright.
//
// Caching strategy (see docs/superpowers/plans/2026-12-28-mobile-offline-capture-followups.md
// Task 6 for the full reasoning, and its final-review fix pass, finding C2,
// for why navigation caching is scoped to carpenter routes only):
// - Navigations (full-page loads) to a carpenter route: network-first,
//   caching each successful, non-redirected, same-origin response by its
//   URL into SHELL_CACHE; on a network failure, serve the most recent
//   cached response for that exact URL, or the precached OFFLINE_URL if
//   nothing was ever cached for it. A cached navigation response was only
//   ever stored after a real successful (non-redirected - i.e. never
//   bounced to /login) fetch, so serving it back offline performs no new
//   authorization decision and reveals nothing a live request wouldn't
//   already have.
// - Navigations to any other route (owner pages, /login, marketing pages):
//   never cached, never served from cache - always a plain network fetch,
//   the same behavior the browser would have with no service worker at
//   all. This service worker is registered from the carpenter layout, but
//   because it's installed at root scope it still receives fetch events
//   for every route on the origin - without this split, an owner's
//   authenticated page would get cached under the same shell this file
//   clears on a *carpenter* user switch, and nothing clears it on a
//   carpenter-to-owner-and-back switch (OfflineSync, which detects that,
//   is mounted only in the carpenter layout and never runs for an owner
//   session) - letting a later offline visitor see a previous owner's
//   cached page with the server-side auth check bypassed entirely, since
//   there's no network round trip to redirect when serving from cache.
// - Other same-origin GET requests (_next/static, icons, manifest, fonts):
//   stale-while-revalidate into STATIC_CACHE, regardless of route - these
//   carry no per-user authenticated content, so sharing them between an
//   owner and a carpenter session is fine.
// - Non-GET requests and cross-origin requests (Vercel Blob images, Pusher)
//   are never intercepted - they always go straight to the network.
const CACHE_VERSION = "v2";
const SHELL_CACHE = `carpenter-shell-${CACHE_VERSION}`;
const STATIC_CACHE = `static-assets-${CACHE_VERSION}`;
const OFFLINE_URL = "/offline.html";
const CURRENT_CACHES = [SHELL_CACHE, STATIC_CACHE];

// Keep in sync with middleware.ts's CARPENTER_PREFIXES by hand - this file
// is a plain static script (no build step), so it can't import that list.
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

function isCarpenterRoute(pathname) {
  return CARPENTER_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll([OFFLINE_URL]))
      .catch(() => {
        // Nothing to do if the precache fetch itself fails (e.g. this exact
        // install happens while already offline) - a never-cached
        // navigation later just falls through networkFirstShell's own
        // "nothing cached at all" branch below.
      }),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => !CURRENT_CACHES.includes(key)).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

async function networkFirstShell(request) {
  try {
    const response = await fetch(request);
    if (response.ok && !response.redirected) {
      const cache = await caches.open(SHELL_CACHE);
      cache.put(request, response.clone());
    }
    return response;
  } catch {
    const cache = await caches.open(SHELL_CACHE);
    const cached = await cache.match(request);
    if (cached) return cached;
    const offline = await caches.match(OFFLINE_URL);
    return offline ?? Response.error();
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(STATIC_CACHE);
  const cached = await cache.match(request);
  const networkFetch = fetch(request)
    .then((response) => {
      if (response.ok) cache.put(request, response.clone());
      return response;
    })
    .catch(() => undefined);
  return cached ?? (await networkFetch) ?? Response.error();
}

const STATIC_ASSET_PATTERN = /\.(?:png|jpg|jpeg|svg|ico|webmanifest|json|woff2?)$/;

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(isCarpenterRoute(url.pathname) ? networkFirstShell(request) : fetch(request));
    return;
  }

  if (url.pathname.startsWith("/_next/static/") || STATIC_ASSET_PATTERN.test(url.pathname)) {
    event.respondWith(staleWhileRevalidate(request));
  }
});

// Background Sync API (Chrome/Edge/Android; no SyncManager on Safari/iOS or
// Firefox). This listener is itself inert where the browser lacks the
// feature - the browser simply never dispatches a "sync" event there, so
// nothing throws. The service worker has no direct access to the page's
// IndexedDB-backed queue (that's `idb`/lib/offline-queue.ts, page-context
// JS bundled by Next - this file is a plain static script with no build
// step), so it asks every open tab to drain its own queue instead of
// draining anything itself.
self.addEventListener("sync", (event) => {
  if (event.tag !== "sync-offline-queue") return;
  event.waitUntil(
    self.clients.matchAll({ type: "window" }).then((clients) => {
      for (const client of clients) {
        client.postMessage({ type: "offline-queue-sync" });
      }
    }),
  );
});
