// Minimal PWA shell service worker - exists only to make the app
// installable and to take control of the page. No caching strategy and no
// sync listener yet: Task 3 extends this file with the offline-queue sync
// handling once that queue exists.

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});
