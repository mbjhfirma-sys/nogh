import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { apiKeys } from "@/db/schema";
import type { AppSession } from "./session";

function requireOwner(session: AppSession) {
  if (session.user.role !== "owner") {
    throw new Error("Not authorized");
  }
}

const apiKeyColumns = {
  id: apiKeys.id,
  organizationId: apiKeys.organizationId,
  name: apiKeys.name,
  keyPrefix: apiKeys.keyPrefix,
  createdAt: apiKeys.createdAt,
  revokedAt: apiKeys.revokedAt,
};

export type ApiKey = {
  id: number;
  organizationId: number;
  name: string;
  keyPrefix: string;
  createdAt: Date;
  revokedAt: Date | null;
};

export async function createApiKey(session: AppSession, name: string): Promise<{ apiKey: ApiKey; rawKey: string }> {
  requireOwner(session);
  const rawKey = randomBytes(32).toString("base64url");
  // Same bcrypt cost factor as users.passwordHash (see lib/password.ts).
  const keyHash = await bcrypt.hash(rawKey, 10);
  const keyPrefix = rawKey.slice(0, 8);
  const [apiKey] = await db
    .insert(apiKeys)
    .values({ organizationId: session.user.organizationId, name, keyHash, keyPrefix })
    .returning(apiKeyColumns);
  return { apiKey, rawKey };
}

export async function listApiKeys(session: AppSession): Promise<ApiKey[]> {
  requireOwner(session);
  return db.select(apiKeyColumns).from(apiKeys).where(eq(apiKeys.organizationId, session.user.organizationId));
}

export async function revokeApiKey(session: AppSession, id: number): Promise<void> {
  requireOwner(session);
  await db
    .update(apiKeys)
    .set({ revokedAt: new Date() })
    .where(and(eq(apiKeys.id, id), eq(apiKeys.organizationId, session.user.organizationId), isNull(apiKeys.revokedAt)));
}

// No AppSession here by design (see the design doc's Authentication
// section) - a request's bearer token is resolved before any session
// concept exists. Scans every non-revoked key's hash since there is no
// plaintext index to look up by; acceptable at this product's scale (a
// handful of keys per org, not thousands of orgs).
export async function resolveApiKey(rawKey: string): Promise<{ organizationId: number } | null> {
  const candidates = await db
    .select({ organizationId: apiKeys.organizationId, keyHash: apiKeys.keyHash })
    .from(apiKeys)
    .where(isNull(apiKeys.revokedAt));
  for (const candidate of candidates) {
    if (await bcrypt.compare(rawKey, candidate.keyHash)) {
      return { organizationId: candidate.organizationId };
    }
  }
  return null;
}
