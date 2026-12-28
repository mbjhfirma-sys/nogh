// PWA shell service worker: makes the app installable, takes control of
// the page, and - from this version on - caches the app shell so a fully
// offline cold start (closed app, or a hard reload with no connection) can
// still open a previously-visited page instead of failing outright.
//
// Caching strategy (see docs/superpowers/plans/2026-12-28-mobile-offline-capture-followups.md
// Task 6 for the full reasoning):
// - Navigations (full-page loads): network-first, caching each successful,
//   non-redirected, same-origin response by its URL into SHELL_CACHE; on a
//   network failure, serve the most recent cached response for that exact
//   URL, or the precached OFFLINE_URL if nothing was ever cached for it.
//   A cached navigation response was only ever stored after a real
//   successful (non-redirected - i.e. never bounced to /login) fetch, so
//   serving it back offline performs no new authorization decision and
//   reveals nothing a live request wouldn't already have.
// - Other same-origin GET requests (_next/static, icons, manifest, fonts):
//   stale-while-revalidate into STATIC_CACHE.
// - Non-GET requests and cross-origin requests (Vercel Blob images, Pusher)
//   are never intercepted - they always go straight to the network.
const CACHE_VERSION = "v1";
const SHELL_CACHE = `carpenter-shell-${CACHE_VERSION}`;
const STATIC_CACHE = `static-assets-${CACHE_VERSION}`;
const OFFLINE_URL = "/offline.html";
const CURRENT_CACHES = [SHELL_CACHE, STATIC_CACHE];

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
    event.respondWith(networkFirstShell(request));
    return;
  }

  if (url.pathname.startsWith("/_next/static/") || STATIC_ASSET_PATTERN.test(url.pathname)) {
    event.respondWith(staleWhileRevalidate(request));
  }
});

// Posted by components/pwa/offline-sync.tsx when it detects a different
// carpenter has logged in on this browser (shared-device case) - clears the
// shell cache so the new carpenter's offline cold start can never render a
// page cached under the previous carpenter's session. Mirrors that same
// component's IndexedDB queue clearing on a user switch.
self.addEventListener("message", (event) => {
  if (event.data?.type === "clear-shell-cache") {
    event.waitUntil(caches.delete(SHELL_CACHE));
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
