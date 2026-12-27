import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { and, desc, eq, isNull } from "drizzle-orm";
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
  return db
    .select(apiKeyColumns)
    .from(apiKeys)
    .where(eq(apiKeys.organizationId, session.user.organizationId))
    .orderBy(desc(apiKeys.id));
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
// concept exists. Narrows to candidates sharing rawKey's 8-char prefix
// (apiKeys.keyPrefix, stored in plaintext specifically for this) before the
// bcrypt-compare loop below - without that, a single request with a
// completely made-up token would bcrypt-compare (deliberately slow, ~100ms+
// per compare) against every non-revoked key platform-wide, an
// amplification cost that scales with every other tenant's key count, not
// just the caller's. The loop still tries every matching candidate
// (normally 0 or 1) rather than assuming the prefix is unique, since two
// different raw keys could theoretically share one by coincidence.
export async function resolveApiKey(rawKey: string): Promise<{ organizationId: number } | null> {
  const candidates = await db
    .select({ organizationId: apiKeys.organizationId, keyHash: apiKeys.keyHash })
    .from(apiKeys)
    .where(and(isNull(apiKeys.revokedAt), eq(apiKeys.keyPrefix, rawKey.slice(0, 8))));
  for (const candidate of candidates) {
    if (await bcrypt.compare(rawKey, candidate.keyHash)) {
      return { organizationId: candidate.organizationId };
    }
  }
  return null;
}
