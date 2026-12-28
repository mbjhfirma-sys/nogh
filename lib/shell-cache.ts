// Keep SHELL_CACHE_NAME in sync with public/sw.js's own SHELL_CACHE constant
// by hand - the service worker is a plain static script (no build step), so
// it can't import this value, and this page-context module can't import
// from it either.
export const SHELL_CACHE_NAME = "carpenter-shell-v2";

// Cache Storage is available directly to page-context JS, not just inside
// the service worker - calling it here avoids depending on
// navigator.serviceWorker.controller, which is null on an uncontrolled page
// (e.g. right after a hard reload before the SW has claimed it), silently
// skipping a postMessage-based clear forever. No-ops outside a secure
// context or a browser without the Cache Storage API.
export async function clearShellCache(): Promise<void> {
  if (typeof caches === "undefined") return;
  await caches.delete(SHELL_CACHE_NAME);
}
