const GATEWAYAPI_URL = "https://gatewayapi.com/rest/mtsms";

/** Sends one SMS via GatewayAPI's classic REST API. `to` must already be a bare
 *  international MSISDN with no "+" (e.g. "4512345678") - normalizing a domestic
 *  number is the caller's job. Returns the provider message id on success, or
 *  null when GatewayAPI is not configured or the request fails. Never throws.
 *
 *  Note: GatewayAPI is steering new customers toward a newer "Messaging API" on a
 *  different host/endpoint. If the owner's account is provisioned there instead
 *  of the classic REST API, only the request shape below needs to change - the
 *  signature and the missing-token guard stay the same. */
export async function sendSms(
  to: string,
  message: string,
): Promise<{ providerMessageId: string } | null> {
  const token = process.env.GATEWAYAPI_API_TOKEN;
  if (!token) {
    console.warn("sendSms: GATEWAYAPI_API_TOKEN not set - SMS disabled");
    return null;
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
        sender: "Nogh",
        message,
        recipients: [{ msisdn: Number(to) }],
      }),
    });
    if (!res.ok) {
      console.error("GatewayAPI send failed", res.status);
      return null;
    }
    const result = (await res.json()) as { ids: number[] };
    return { providerMessageId: String(result.ids[0]) };
  } catch (err) {
    console.error("GatewayAPI send failed", err);
    return null;
  }
}
