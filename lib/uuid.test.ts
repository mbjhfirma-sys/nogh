import { describe, it, expect, vi, afterEach } from "vitest";
import { generateId } from "./uuid";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("generateId", () => {
  it("returns a string id", () => {
    expect(typeof generateId()).toBe("string");
  });

  it("generates a different id on each call", () => {
    expect(generateId()).not.toBe(generateId());
  });

  it("uses crypto.randomUUID when available", () => {
    const randomUUID = vi.fn().mockReturnValue("fixed-uuid-from-randomUUID");
    vi.stubGlobal("crypto", { ...globalThis.crypto, randomUUID });

    expect(generateId()).toBe("fixed-uuid-from-randomUUID");
    expect(randomUUID).toHaveBeenCalled();
  });

  it("falls back to crypto.getRandomValues when crypto.randomUUID is unavailable (insecure context over plain HTTP), returning a valid v4 UUID", () => {
    // Matches components/ui/toast.tsx's own documented reason this matters:
    // carpenters reach this app over plain HTTP via a LAN IP on their
    // phones, where crypto.randomUUID is undefined but getRandomValues
    // (never secure-context-gated) still works.
    vi.stubGlobal("crypto", { getRandomValues: globalThis.crypto.getRandomValues.bind(globalThis.crypto) });

    const id = generateId();

    expect(id).toMatch(UUID_PATTERN);
  });
});
