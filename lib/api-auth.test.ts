import { describe, it, expect, afterEach } from "vitest";
import { createTestUser, deleteTestUser, deleteTestApiKey } from "@/db/test-helpers";
import { createApiKey, revokeApiKey } from "@/lib/data/api-keys";
import type { AppSession } from "@/lib/data/session";
import { requireApiKey, ApiAuthError } from "./api-auth";

const cleanupUsers: number[] = [];
const cleanupApiKeys: number[] = [];

afterEach(async () => {
  for (const id of cleanupApiKeys.splice(0)) await deleteTestApiKey(id);
  for (const id of cleanupUsers.splice(0)) await deleteTestUser(id);
});

function ownerSession(user: { id: number; organizationId: number }): AppSession {
  return { user: { id: user.id, role: "owner", organizationId: user.organizationId } };
}

function requestWithAuthHeader(header: string | null): Request {
  const headers = new Headers();
  if (header !== null) headers.set("Authorization", header);
  return new Request("https://example.com/api/v1/projects", { headers });
}

describe("requireApiKey", () => {
  it("resolves organizationId from a valid Bearer key", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const { apiKey, rawKey } = await createApiKey(ownerSession(owner), "Zapier");
    cleanupApiKeys.push(apiKey.id);

    const result = await requireApiKey(requestWithAuthHeader(`Bearer ${rawKey}`));

    expect(result).toEqual({ organizationId: owner.organizationId });
  });

  it("throws ApiAuthError for a missing Authorization header", async () => {
    await expect(requireApiKey(requestWithAuthHeader(null))).rejects.toThrow(ApiAuthError);
  });

  it("throws ApiAuthError for an unknown or revoked key", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const { apiKey, rawKey } = await createApiKey(ownerSession(owner), "Zapier");
    cleanupApiKeys.push(apiKey.id);
    await revokeApiKey(ownerSession(owner), apiKey.id);

    await expect(requireApiKey(requestWithAuthHeader(`Bearer ${rawKey}`))).rejects.toThrow(ApiAuthError);
    await expect(requireApiKey(requestWithAuthHeader("Bearer not-a-real-key"))).rejects.toThrow(ApiAuthError);
  });

  it("throws ApiAuthError for an Authorization header that isn't a Bearer token", async () => {
    await expect(requireApiKey(requestWithAuthHeader("Basic dXNlcjpwYXNz"))).rejects.toThrow(ApiAuthError);
  });
});
