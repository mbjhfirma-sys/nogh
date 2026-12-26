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

  it("appends zip code and city to the address when the API returns them", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ name: "Test A/S", address: "Testvej 1", zipcode: "8000", city: "Aarhus C" }),
      })
    );
    await expect(lookupCvr("12345678")).resolves.toEqual({ name: "Test A/S", address: "Testvej 1, 8000 Aarhus C" });
  });

  it("falls back to cityname when city is absent", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ name: "Test A/S", address: "Testvej 1", zipcode: "8000", cityname: "Aarhus C" }),
      })
    );
    await expect(lookupCvr("12345678")).resolves.toEqual({ name: "Test A/S", address: "Testvej 1, 8000 Aarhus C" });
  });

  it("returns null when the CVR isn't found", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 404, json: async () => ({ error: "NOT_FOUND" }) }));
    await expect(lookupCvr("00000000")).resolves.toBeNull();
  });

  it("returns null for NOT_FOUND regardless of the HTTP status it arrives with", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ error: "NOT_FOUND" }) }));
    await expect(lookupCvr("00000000")).resolves.toBeNull();
  });

  it.each(["QUOTA_EXCEEDED", "BANNED", "INVALID_UA", "INTERNAL_ERROR"])(
    "throws the Danish unavailable error for the API error code %s",
    async (error) => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ error }) }));
      await expect(lookupCvr("12345678")).rejects.toThrow(UNAVAILABLE);
    }
  );

  it("identifies itself with a descriptive User-Agent, since cvrapi.dk rejects default ones", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ name: "Test A/S", address: "Testvej 1" }) });
    vi.stubGlobal("fetch", fetchMock);
    await lookupCvr("12345678");
    expect(fetchMock.mock.calls[0][1]?.headers?.["User-Agent"]).toMatch(/Simpledesk/);
  });

  it("throws a Danish error when the API is unavailable", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network down")));
    await expect(lookupCvr("12345678")).rejects.toThrow(UNAVAILABLE);
  });

  it("throws the same Danish error on a non-2xx response", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 503, json: async () => ({}) }));
    await expect(lookupCvr("12345678")).rejects.toThrow(UNAVAILABLE);
  });

  it("throws the same Danish error when the body cannot be parsed", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => { throw new SyntaxError("Unexpected token <"); } }));
    await expect(lookupCvr("12345678")).rejects.toThrow(UNAVAILABLE);
  });
});
