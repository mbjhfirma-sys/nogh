import { describe, it, expect, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import { createTestUser, deleteTestUser, deleteTestApiKey } from "@/db/test-helpers";
import { organizations } from "@/db/schema";
import { db } from "@/db";
import { createApiKey, listApiKeys, revokeApiKey, resolveApiKey } from "./api-keys";
import type { AppSession } from "./session";

const cleanupUsers: number[] = [];
const cleanupApiKeys: number[] = [];
const cleanupOrgs: number[] = [];

afterEach(async () => {
  for (const id of cleanupApiKeys.splice(0)) await deleteTestApiKey(id);
  for (const id of cleanupUsers.splice(0)) await deleteTestUser(id);
  // Orgs last: users above still reference their organization_id row until
  // their own deletes have committed.
  for (const id of cleanupOrgs.splice(0)) await db.delete(organizations).where(eq(organizations.id, id));
});

function ownerSession(user: { id: number; organizationId: number }): AppSession {
  return { user: { id: user.id, role: "owner", organizationId: user.organizationId } };
}
function carpenterSession(user: { id: number; organizationId: number }): AppSession {
  return { user: { id: user.id, role: "carpenter", organizationId: user.organizationId } };
}

describe("api-keys data layer", () => {
  it("creates an API key, returning the raw key only in the creation response", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);

    const { apiKey, rawKey } = await createApiKey(ownerSession(owner), "Zapier");
    cleanupApiKeys.push(apiKey.id);

    expect(rawKey).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(apiKey.name).toBe("Zapier");
    expect(apiKey.keyPrefix).toBe(rawKey.slice(0, 8));
    expect(apiKey.organizationId).toBe(owner.organizationId);
    expect(apiKey.revokedAt).toBeNull();
    expect(apiKey).not.toHaveProperty("keyHash");
    expect(apiKey).not.toHaveProperty("rawKey");
  });

  it("lists keys without ever exposing the raw key or hash", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const { apiKey } = await createApiKey(ownerSession(owner), "Internt script");
    cleanupApiKeys.push(apiKey.id);

    const keys = await listApiKeys(ownerSession(owner));
    expect(keys).toHaveLength(1);
    expect(keys[0].id).toBe(apiKey.id);
    expect(keys[0]).not.toHaveProperty("keyHash");
    expect(JSON.stringify(keys)).not.toContain("keyHash");
  });

  it("revokes a key, after which resolveApiKey no longer resolves it", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const { apiKey, rawKey } = await createApiKey(ownerSession(owner), "Zapier");
    cleanupApiKeys.push(apiKey.id);

    expect(await resolveApiKey(rawKey)).toEqual({ organizationId: owner.organizationId });

    await revokeApiKey(ownerSession(owner), apiKey.id);

    expect(await resolveApiKey(rawKey)).toBeNull();
    const [afterRevoke] = await listApiKeys(ownerSession(owner));
    expect(afterRevoke.revokedAt).not.toBeNull();
  });

  it("revoking an already-revoked key is a no-op, not an error", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const { apiKey } = await createApiKey(ownerSession(owner), "Zapier");
    cleanupApiKeys.push(apiKey.id);

    await revokeApiKey(ownerSession(owner), apiKey.id);
    await expect(revokeApiKey(ownerSession(owner), apiKey.id)).resolves.toBeUndefined();

    const [onlyOne] = await listApiKeys(ownerSession(owner));
    expect(onlyOne.revokedAt).not.toBeNull();
  });

  it("resolveApiKey returns null for an unknown raw key", async () => {
    expect(await resolveApiKey("not-a-real-key")).toBeNull();
  });

  it("resolveApiKey returns null for an unknown key that happens to share a real key's 8-char prefix (I4)", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const { apiKey, rawKey } = await createApiKey(ownerSession(owner), "Zapier");
    cleanupApiKeys.push(apiKey.id);

    // Same prefix as the real key (resolveApiKey now narrows its candidate
    // query by keyPrefix before bcrypt-comparing - see lib/data/api-keys.ts)
    // but a completely different key overall, so it must still resolve to
    // null rather than false-matching the real key's hash.
    const sharingPrefix = rawKey.slice(0, 8) + "not-the-rest-of-the-real-key";
    expect(sharingPrefix.slice(0, 8)).toBe(apiKey.keyPrefix);
    expect(await resolveApiKey(sharingPrefix)).toBeNull();

    // The real key must still resolve correctly after narrowing the query.
    expect(await resolveApiKey(rawKey)).toEqual({ organizationId: owner.organizationId });
  });

  it("rejects a non-owner session for create/list/revoke", async () => {
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);

    await expect(createApiKey(carpenterSession(carpenter), "Zapier")).rejects.toThrow("Not authorized");
    await expect(listApiKeys(carpenterSession(carpenter))).rejects.toThrow("Not authorized");
    await expect(revokeApiKey(carpenterSession(carpenter), 1)).rejects.toThrow("Not authorized");
  });
});

describe("organization boundary", () => {
  it("never lets an owner list or revoke another organization's API key", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);

    const [orgB] = await db.insert(organizations).values({ name: "Org B (api-keys.test)" }).returning();
    cleanupOrgs.push(orgB.id);
    const ownerB = await createTestUser({ role: "owner", organizationId: orgB.id });
    cleanupUsers.push(ownerB.id);

    const { apiKey: keyB } = await createApiKey(ownerSession(ownerB), "Org B key");
    cleanupApiKeys.push(keyB.id);

    const ownKeys = await listApiKeys(ownerSession(owner));
    expect(ownKeys.find((k) => k.id === keyB.id)).toBeUndefined();

    // Smuggling org B's key id through org A's session must not revoke it.
    await revokeApiKey(ownerSession(owner), keyB.id);
    const [stillActive] = await listApiKeys(ownerSession(ownerB));
    expect(stillActive.revokedAt).toBeNull();
  });
});
