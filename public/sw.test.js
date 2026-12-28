// public/sw.js is a plain static script (no build step, not a module), so
// it can't be `import`-ed like the rest of this codebase. This loads its
// real source text into a sandboxed context with a minimal fake
// ServiceWorkerGlobalScope/Cache Storage, and drives it exactly the way a
// browser would (register listeners on install, then dispatch "fetch"
// events) - exercising the actual file's logic, not a reimplementation of
// it. Closes final-review finding I6: the SW's caching strategy previously
// had zero automated coverage.
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";

const SW_SOURCE = readFileSync(join(process.cwd(), "public/sw.js"), "utf-8");

function makeFakeCacheStorage() {
  const named = new Map();
  function makeCache() {
    const store = new Map();
    return {
      async match(request) {
        return store.get(typeof request === "string" ? request : request.url);
      },
      async put(request, response) {
        store.set(typeof request === "string" ? request : request.url, response);
      },
      async delete(request) {
        return store.delete(typeof request === "string" ? request : request.url);
      },
      async addAll(urls) {
        for (const url of urls) store.set(url, { ok: true, url, _precached: true });
      },
      _store: store,
    };
  }
  return {
    async open(name) {
      if (!named.has(name)) named.set(name, makeCache());
      return named.get(name);
    },
    async delete(name) {
      return named.delete(name);
    },
    async keys() {
      return [...named.keys()];
    },
    async match(request) {
      for (const cache of named.values()) {
        const hit = await cache.match(request);
        if (hit) return hit;
      }
      return undefined;
    },
    _named: named,
  };
}

function loadServiceWorker() {
  const listeners = {};
  const self = {
    location: { origin: "https://carpenter.example" },
    addEventListener(type, handler) {
      listeners[type] = handler;
    },
    skipWaiting: vi.fn(),
    clients: { claim: vi.fn().mockResolvedValue(undefined), matchAll: vi.fn().mockResolvedValue([]) },
  };
  const caches = makeFakeCacheStorage();
  const fetchMock = vi.fn();
  const context = {
    self,
    caches,
    fetch: fetchMock,
    URL,
    Response: { error: () => ({ ok: false, _networkError: true }) },
    console,
  };
  vm.createContext(context);
  vm.runInContext(SW_SOURCE, context);
  return { listeners, caches, fetch: fetchMock, self };
}

function makeRequest(url, { mode = "navigate", method = "GET" } = {}) {
  return { url, mode, method };
}

function dispatchFetch(listeners, request) {
  let responded;
  let waited;
  const event = {
    request,
    respondWith(promise) {
      responded = promise;
    },
    waitUntil(promise) {
      waited = promise;
    },
  };
  listeners.fetch(event);
  return { response: responded, waited };
}

async function install(sw) {
  let waited;
  sw.listeners.install({ waitUntil: (p) => (waited = p) });
  await waited;
}

describe("public/sw.js", () => {
  it("caches a successful carpenter-route navigation response and serves it back on a later network failure", async () => {
    const sw = loadServiceWorker();
    await install(sw);
    const request = makeRequest("https://carpenter.example/hjem");
    sw.fetch.mockResolvedValueOnce({ ok: true, redirected: false, clone: () => ({ ok: true, redirected: false }) });

    const first = await dispatchFetch(sw.listeners, request).response;
    expect(first.ok).toBe(true);

    sw.fetch.mockRejectedValueOnce(new Error("offline"));
    const second = await dispatchFetch(sw.listeners, request).response;
    expect(second).toEqual({ ok: true, redirected: false });
  });

  it("never caches, and never serves from cache, a navigation to a non-carpenter route (final-review finding C2)", async () => {
    const sw = loadServiceWorker();
    await install(sw);
    const request = makeRequest("https://carpenter.example/dashboard");
    sw.fetch.mockResolvedValueOnce({ ok: true, redirected: false, clone: () => ({ ok: true, redirected: false }) });

    await dispatchFetch(sw.listeners, request).response;
    const shellCache = await sw.caches.open("carpenter-shell-v2");
    expect(await shellCache.match(request)).toBeUndefined();

    // A later offline visit must go straight to the network (and therefore
    // fail/reject, exactly as it would with no service worker at all) -
    // never fall back to a cached copy of someone else's session.
    sw.fetch.mockRejectedValueOnce(new Error("offline"));
    await expect(dispatchFetch(sw.listeners, request).response).rejects.toThrow("offline");
  });

  it("falls back to the precached offline page when a carpenter route has never been cached and the network fails", async () => {
    const sw = loadServiceWorker();
    await install(sw);
    const request = makeRequest("https://carpenter.example/mine-timer");
    sw.fetch.mockRejectedValueOnce(new Error("offline"));

    const response = await dispatchFetch(sw.listeners, request).response;
    expect(response.url).toBe("/offline.html");
  });

  it("deletes a previous cache version on activate, so a bump purges anything cached under the old scope", async () => {
    const sw = loadServiceWorker();
    await sw.caches.open("carpenter-shell-v1");
    let waited;
    sw.listeners.activate({ waitUntil: (p) => (waited = p) });
    await waited;

    expect(await sw.caches.keys()).not.toContain("carpenter-shell-v1");
  });

  it("ignores non-GET requests and cross-origin requests entirely", () => {
    const sw = loadServiceWorker();
    const postRequest = makeRequest("https://carpenter.example/hjem", { method: "POST" });
    const { response: postResponse } = dispatchFetch(sw.listeners, postRequest);
    expect(postResponse).toBeUndefined();

    const crossOriginRequest = makeRequest("https://blob.vercel-storage.com/photo.jpg", { mode: "cors" });
    const { response: crossOriginResponse } = dispatchFetch(sw.listeners, crossOriginRequest);
    expect(crossOriginResponse).toBeUndefined();
  });
});
