import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { send } = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("resend", () => ({
  Resend: vi.fn().mockImplementation(function ResendMock() {
    return { emails: { send } };
  }),
}));

// Load a fresh copy of lib/email.ts with the given env. The guard reads env at
// module scope (like lib/realtime.ts), so each case needs its own module instance.
async function loadEmailModule(apiKey: string, from: string) {
  vi.resetModules();
  vi.stubEnv("RESEND_API_KEY", apiKey);
  vi.stubEnv("RESEND_FROM_EMAIL", from);
  return import("./email");
}

describe("sendEmail", () => {
  beforeEach(() => send.mockReset());
  afterEach(() => vi.unstubAllEnvs());

  it("sends via Resend and returns the provider message id", async () => {
    const { sendEmail } = await loadEmailModule("re_test", "Nogh <noreply@example.com>");
    send.mockResolvedValueOnce({ data: { id: "abc123" }, error: null });
    const result = await sendEmail("test@example.com", "Emne", "<p>Hej</p>");
    expect(result).toEqual({ providerMessageId: "abc123" });
  });

  it("passes from, to, subject and html through to Resend", async () => {
    const { sendEmail } = await loadEmailModule("re_test", "Nogh <noreply@example.com>");
    send.mockResolvedValueOnce({ data: { id: "abc123" }, error: null });
    await sendEmail("test@example.com", "Emne", "<p>Hej</p>");
    expect(send).toHaveBeenCalledWith({
      from: "Nogh <noreply@example.com>",
      to: "test@example.com",
      subject: "Emne",
      html: "<p>Hej</p>",
    });
  });

  it("returns null when Resend responds with an error field", async () => {
    const { sendEmail } = await loadEmailModule("re_test", "Nogh <noreply@example.com>");
    send.mockResolvedValueOnce({ data: null, error: { message: "rejected" } });
    const result = await sendEmail("test@example.com", "Emne", "<p>Hej</p>");
    expect(result).toBeNull();
  });

  it("returns null (does not throw) when the Resend call rejects", async () => {
    const { sendEmail } = await loadEmailModule("re_test", "Nogh <noreply@example.com>");
    send.mockRejectedValueOnce(new Error("network down"));
    const result = await sendEmail("test@example.com", "Emne", "<p>Hej</p>");
    expect(result).toBeNull();
  });

  it("does not call send when RESEND_API_KEY is missing", async () => {
    const { sendEmail } = await loadEmailModule("", "Nogh <noreply@example.com>");
    const result = await sendEmail("test@example.com", "Emne", "<p>Hej</p>");
    expect(result).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  it("does not call send when RESEND_FROM_EMAIL is missing", async () => {
    const { sendEmail } = await loadEmailModule("re_test", "");
    const result = await sendEmail("test@example.com", "Emne", "<p>Hej</p>");
    expect(result).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });
});
