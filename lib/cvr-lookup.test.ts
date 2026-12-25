import { afterEach, describe, expect, it, vi } from "vitest";
import { lookupCvr } from "./cvr-lookup";

const UNAVAILABLE = "CVR-opslag er ikke tilgængeligt lige nu";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("lookupCvr", () => {
  it("returns the company name and address for a known CVR", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ name: "Test A/S", address: "Testvej 1" }) }));
    await expect(lookupCvr("12345678")).resolves.toEqual({ name: "Test A/S", address: "Testvej 1" });
  });

  it("returns null when the CVR isn't found", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ error: true }) }));
    await expect(lookupCvr("00000000")).resolves.toBeNull();
  });

  it("throws a Danish error when the API is unavailable", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network down")));
    await expect(lookupCvr("12345678")).rejects.toThrow(UNAVAILABLE);
  });

  it("throws the same Danish error on a non-2xx response", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 503, json: async () => ({ error: true }) }));
    await expect(lookupCvr("12345678")).rejects.toThrow(UNAVAILABLE);
  });

  it("throws the same Danish error when the body cannot be parsed", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => { throw new SyntaxError("Unexpected token <"); } }));
    await expect(lookupCvr("12345678")).rejects.toThrow(UNAVAILABLE);
  });
});
