export type CvrLookupResult = { name: string; address: string } | null;

const UNAVAILABLE_MESSAGE = "CVR-opslag er ikke tilgængeligt lige nu";

// cvrapi.dk rejects default User-Agent strings (INVALID_UA) and asks callers to
// name the company and project behind the lookup.
const USER_AGENT = "Nogh - CVR-opslag i kundekartotek";

/**
 * Looks up a Danish company by CVR number via cvrapi.dk.
 *
 * Resolves to `null` when the API reports no match. It signals every error,
 * no-match included, as a string code in the body (`{ "error": "NOT_FOUND" }`),
 * usually on a non-2xx status - so the body is read before the status is judged.
 * Throws a Danish error when the service itself is unavailable: network
 * failure, any other error code (e.g. QUOTA_EXCEEDED), or an unusable body. The UI should show
 * these two cases differently.
 *
 * Stateless: no tenant data, no session, no organization scoping.
 */
export async function lookupCvr(cvr: string): Promise<CvrLookupResult> {
  const url = `https://cvrapi.dk/api?search=${encodeURIComponent(cvr)}&country=dk`;

  let response: Response;
  try {
    response = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
  } catch {
    throw new Error(UNAVAILABLE_MESSAGE);
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new Error(UNAVAILABLE_MESSAGE);
  }

  if (typeof body !== "object" || body === null) {
    throw new Error(UNAVAILABLE_MESSAGE);
  }

  const { error } = body as { error?: unknown };
  if (error === "NOT_FOUND") {
    return null;
  }
  if (error || !response.ok) {
    throw new Error(UNAVAILABLE_MESSAGE);
  }

  const { name, address } = body as { name?: unknown; address?: unknown };
  if (typeof name !== "string" || typeof address !== "string") {
    throw new Error(UNAVAILABLE_MESSAGE);
  }

  return { name, address };
}
