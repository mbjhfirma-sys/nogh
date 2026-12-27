// Minimal PWA shell service worker - exists only to make the app
// installable and to take control of the page. Still no caching strategy -
// that's out of scope here.

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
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
