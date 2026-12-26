import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { sendSms } from "./sms";

// lib/sms.ts uses plain fetch and reads GATEWAYAPI_API_TOKEN at call time,
// so stubbing global fetch and the env per test is enough - no module reload.
const fetchMock = vi.fn();

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

describe("sendSms", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("posts to GatewayAPI and returns the provider message id", async () => {
    vi.stubEnv("GATEWAYAPI_API_TOKEN", "tok_test");
    fetchMock.mockResolvedValueOnce(jsonResponse({ ids: [12345] }));
    const result = await sendSms("4512345678", "Hej");
    expect(result).toEqual({ ok: true, providerMessageId: "12345" });
  });

  it("sends the Token auth header, JSON body and REST endpoint", async () => {
    vi.stubEnv("GATEWAYAPI_API_TOKEN", "tok_test");
    fetchMock.mockResolvedValueOnce(jsonResponse({ ids: [1] }));
    await sendSms("4512345678", "Hej");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://gatewayapi.com/rest/mtsms");
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({
      Authorization: "Token tok_test",
      "Content-Type": "application/json",
    });
    expect(JSON.parse(init.body)).toEqual({
      sender: "Simpledesk",
      message: "Hej",
      recipients: [{ msisdn: 4512345678 }],
    });
  });

  it("returns a send failure when GatewayAPI responds with a non-2xx status", async () => {
    vi.stubEnv("GATEWAYAPI_API_TOKEN", "tok_test");
    fetchMock.mockResolvedValueOnce(jsonResponse({ message: "bad token" }, 401));
    const result = await sendSms("4512345678", "Hej");
    expect(result).toEqual({ ok: false, error: "SMS'en kunne ikke sendes. Tjek nummeret, og prøv igen." });
  });

  it("returns a send failure (does not throw) when fetch rejects", async () => {
    vi.stubEnv("GATEWAYAPI_API_TOKEN", "tok_test");
    fetchMock.mockRejectedValueOnce(new Error("network down"));
    const result = await sendSms("4512345678", "Hej");
    expect(result).toEqual({ ok: false, error: "SMS'en kunne ikke sendes. Tjek nummeret, og prøv igen." });
  });

  it("returns a send failure when the response carries no message id", async () => {
    vi.stubEnv("GATEWAYAPI_API_TOKEN", "tok_test");
    fetchMock.mockResolvedValueOnce(jsonResponse({ ids: [] }));
    const result = await sendSms("4512345678", "Hej");
    expect(result).toEqual({ ok: false, error: "SMS'en kunne ikke sendes. Tjek nummeret, og prøv igen." });
  });

  it("does not call fetch when GATEWAYAPI_API_TOKEN is missing", async () => {
    vi.stubEnv("GATEWAYAPI_API_TOKEN", "");
    const result = await sendSms("4512345678", "Hej");
    expect(result).toEqual({ ok: false, error: "SMS-afsendelse er ikke konfigureret endnu" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
