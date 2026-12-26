"use client";

import { useEffect, useState } from "react";

const STORAGE_KEY = "pwa-install-prompt-status";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

/**
 * Chrome/Edge fire `beforeinstallprompt` only when the page meets the
 * installability criteria (manifest + registered service worker) and the
 * user hasn't already installed or dismissed it - most browsers (Safari,
 * Firefox) and an already-installed/dismissed session simply never fire it,
 * so this renders nothing.
 */
export function InstallPrompt() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    function handleBeforeInstallPrompt(event: Event) {
      event.preventDefault();
      if (localStorage.getItem(STORAGE_KEY)) return;
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    }

    function handleAppInstalled() {
      localStorage.setItem(STORAGE_KEY, "installed");
      setDeferredPrompt(null);
    }

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  if (!deferredPrompt) return null;

  async function handleInstall() {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    // "accepted" is persisted by the `appinstalled` listener above, which
    // fires regardless of whether install was triggered from this banner or
    // the browser's own UI - only the decline path needs handling here.
    if (outcome === "dismissed") {
      handleDismiss();
      return;
    }
    setDeferredPrompt(null);
  }

  function handleDismiss() {
    localStorage.setItem(STORAGE_KEY, "dismissed");
    setDeferredPrompt(null);
  }

  return (
    <div className="fixed bottom-4 left-4 right-4 z-50 flex items-center gap-3 rounded-lg bg-surface-container-lowest px-4 py-3 shadow-lg sm:left-auto sm:right-4 sm:w-96">
      <p className="flex-1 font-body-md text-body-md text-on-surface">
        Installer appen på din hjemmeskærm for hurtigere adgang.
      </p>
      <button
        onClick={handleInstall}
        className="shrink-0 rounded-lg bg-primary px-3 py-1.5 font-title-sm text-title-sm text-on-primary"
      >
        Installer
      </button>
      <button onClick={handleDismiss} aria-label="Luk" className="shrink-0 text-on-surface-variant">
        <span className="material-symbols-outlined">close</span>
      </button>
    </div>
  );
}
