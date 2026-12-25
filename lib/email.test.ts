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
    const result = await sendEmail("test@example.com", "Emne", "Hej\n<10 m2");
    expect(result).toEqual({ ok: true, providerMessageId: "abc123" });
  });

  it("passes from, to, subject and plain text through to Resend", async () => {
    const { sendEmail } = await loadEmailModule("re_test", "Nogh <noreply@example.com>");
    send.mockResolvedValueOnce({ data: { id: "abc123" }, error: null });
    await sendEmail("test@example.com", "Emne", "Hej\n<10 m2");
    expect(send).toHaveBeenCalledWith({
      from: "Nogh <noreply@example.com>",
      to: "test@example.com",
      subject: "Emne",
      text: "Hej\n<10 m2",
    });
  });

  it("returns a send failure when Resend responds with an error field", async () => {
    const { sendEmail } = await loadEmailModule("re_test", "Nogh <noreply@example.com>");
    send.mockResolvedValueOnce({ data: null, error: { message: "rejected" } });
    const result = await sendEmail("test@example.com", "Emne", "Hej\n<10 m2");
    expect(result).toEqual({ ok: false, error: "E-mailen kunne ikke sendes. Tjek adressen, og prøv igen." });
  });

  it("returns a send failure (does not throw) when the Resend call rejects", async () => {
    const { sendEmail } = await loadEmailModule("re_test", "Nogh <noreply@example.com>");
    send.mockRejectedValueOnce(new Error("network down"));
    const result = await sendEmail("test@example.com", "Emne", "Hej\n<10 m2");
    expect(result).toEqual({ ok: false, error: "E-mailen kunne ikke sendes. Tjek adressen, og prøv igen." });
  });

  it("does not call send when RESEND_API_KEY is missing", async () => {
    const { sendEmail } = await loadEmailModule("", "Nogh <noreply@example.com>");
    const result = await sendEmail("test@example.com", "Emne", "Hej\n<10 m2");
    expect(result).toEqual({ ok: false, error: "E-mail-afsendelse er ikke konfigureret endnu" });
    expect(send).not.toHaveBeenCalled();
  });

  it("does not call send when RESEND_FROM_EMAIL is missing", async () => {
    const { sendEmail } = await loadEmailModule("re_test", "");
    const result = await sendEmail("test@example.com", "Emne", "Hej\n<10 m2");
    expect(result).toEqual({ ok: false, error: "E-mail-afsendelse er ikke konfigureret endnu" });
    expect(send).not.toHaveBeenCalled();
  });

  it("passes attachments through to Resend when given", async () => {
    const { sendEmail } = await loadEmailModule("re_test", "Nogh <noreply@example.com>");
    send.mockResolvedValueOnce({ data: { id: "abc123" }, error: null });
    const content = Buffer.from("fake-pdf-bytes");
    await sendEmail("test@example.com", "Emne", "Hej", [
      { filename: "tilbud.pdf", content, contentType: "application/pdf" },
    ]);
    expect(send).toHaveBeenCalledWith({
      from: "Nogh <noreply@example.com>",
      to: "test@example.com",
      subject: "Emne",
      text: "Hej",
      attachments: [{ filename: "tilbud.pdf", content, contentType: "application/pdf" }],
    });
  });

  it("omits the attachments field entirely when none are given", async () => {
    const { sendEmail } = await loadEmailModule("re_test", "Nogh <noreply@example.com>");
    send.mockResolvedValueOnce({ data: { id: "abc123" }, error: null });
    await sendEmail("test@example.com", "Emne", "Hej\n<10 m2");
    expect(send).toHaveBeenCalledWith({
      from: "Nogh <noreply@example.com>",
      to: "test@example.com",
      subject: "Emne",
      text: "Hej\n<10 m2",
    });
  });
});
