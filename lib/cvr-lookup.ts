export type CvrLookupResult = { name: string; address: string } | null;

const UNAVAILABLE_MESSAGE = "CVR-opslag er ikke tilgængeligt lige nu";

/**
 * Looks up a Danish company by CVR number via cvrapi.dk.
 *
 * Resolves to `null` when the API reports no match (error-shaped body).
 * Throws a Danish error when the service itself is unavailable: network
 * failure, non-2xx response, or an unparseable body. The UI should show
 * these two cases differently.
 *
 * Stateless: no tenant data, no session, no organization scoping.
 */
export async function lookupCvr(cvr: string): Promise<CvrLookupResult> {
  const url = `https://cvrapi.dk/api?search=${encodeURIComponent(cvr)}&country=dk`;

  let response: Response;
  try {
    response = await fetch(url);
  } catch {
    throw new Error(UNAVAILABLE_MESSAGE);
  }

  if (!response.ok) {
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

  if ((body as { error?: unknown }).error === true) {
    return null;
  }

  const { name, address } = body as { name?: unknown; address?: unknown };
  if (typeof name !== "string" || typeof address !== "string") {
    throw new Error(UNAVAILABLE_MESSAGE);
  }

  return { name, address };
}
