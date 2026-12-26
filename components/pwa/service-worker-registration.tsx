"use client";

import { useEffect } from "react";

/**
 * Registers the PWA shell's service worker. No-ops outside a browser that
 * supports it (older Safari, some in-app webviews) rather than throwing.
 */
export function ServiceWorkerRegistration() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;

    navigator.serviceWorker.register("/sw.js").catch((error) => {
      console.error("Service worker registration failed", error);
    });
  }, []);

  return null;
}
