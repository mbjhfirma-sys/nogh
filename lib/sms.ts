import type { SendResult } from "./email";

const GATEWAYAPI_URL = "https://gatewayapi.com/rest/mtsms";

const NOT_CONFIGURED: SendResult = { ok: false, error: "SMS-afsendelse er ikke konfigureret endnu" };
const SEND_FAILED: SendResult = { ok: false, error: "SMS'en kunne ikke sendes. Tjek nummeret, og prøv igen." };

/** Sends one SMS via GatewayAPI's classic REST API. `to` must already be a bare
 *  international MSISDN with no "+" (e.g. "4512345678") - normalizing a domestic
 *  number is the caller's job. Never throws; the result tells a missing
 *  configuration apart from a send the provider rejected.
 *
 *  Note: GatewayAPI is steering new customers toward a newer "Messaging API" on a
 *  different host/endpoint. If the owner's account is provisioned there instead
 *  of the classic REST API, only the request shape below needs to change - the
 *  signature and the missing-token guard stay the same. */
export async function sendSms(
  to: string,
  message: string,
): Promise<SendResult> {
  const token = process.env.GATEWAYAPI_API_TOKEN;
  if (!token) {
    console.warn("sendSms: GATEWAYAPI_API_TOKEN not set - SMS disabled");
    return NOT_CONFIGURED;
  }
  try {
    const res = await fetch(GATEWAYAPI_URL, {
      method: "POST",
      headers: {
        // GatewayAPI's REST API uses the "Token" scheme, not HTTP Basic.
        Authorization: `Token ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        sender: "Simpledesk",
        message,
        recipients: [{ msisdn: Number(to) }],
      }),
    });
    if (!res.ok) {
      console.error("GatewayAPI send failed", res.status);
      return SEND_FAILED;
    }
    const result = (await res.json()) as { ids: number[] };
    if (result.ids[0] === undefined) {
      console.error("GatewayAPI returned no message id", result);
      return SEND_FAILED;
    }
    return { ok: true, providerMessageId: String(result.ids[0]) };
  } catch (err) {
    console.error("GatewayAPI send failed", err);
    return SEND_FAILED;
  }
}
