import { resolveApiKey } from "@/lib/data/api-keys";

/**
 * Thrown by requireApiKey for a missing/malformed Authorization header, or an
 * unknown/revoked key - every app/api/v1/* route catches this one error type
 * and turns it into a 401 JSON response, never a 500. Same subclass-and-catch
 * convention as QuoteDraftError in lib/ai/quote-draft.ts.
 */
export class ApiAuthError extends Error {}

const INVALID_KEY_MESSAGE = "Invalid or missing API key";

/**
 * Resolves the organizationId a public API request is scoped to, from its
 * `Authorization: Bearer <key>` header. Deliberately never produces an
 * AppSession - see the design doc's Authentication section: a resolved key is
 * its own, smaller `{ organizationId }` shape, so there is no code path by
 * which an API key could reach an owner-only mutation.
 */
export async function requireApiKey(request: Request): Promise<{ organizationId: number }> {
  const header = request.headers.get("Authorization");
  const key = header?.match(/^Bearer (.+)$/)?.[1];
  if (!key) throw new ApiAuthError(INVALID_KEY_MESSAGE);

  const resolved = await resolveApiKey(key);
  if (!resolved) throw new ApiAuthError(INVALID_KEY_MESSAGE);

  return resolved;
}
