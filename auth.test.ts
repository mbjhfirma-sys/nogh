// @vitest-environment node
import { describe, it, expect, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { organizations, users } from "@/db/schema";
import { hashPassword } from "@/lib/password";
import { handlers, authorize } from "./auth";

describe("auth host trust", () => {
  it("does not reject requests as an untrusted host outside development", async () => {
    // Vitest runs with NODE_ENV=test, the same as a real production deploy in
    // that it is not "development" - so this reproduces what real users hit.
    const request = new NextRequest("http://localhost:3000/api/auth/session");
    const response = await handlers.GET(request);
    const body = await response.json();

    expect(response.status).not.toBe(500);
    expect(body?.message).not.toBe(
      "There was a problem with the server configuration. Check the server logs for more information."
    );
  });
});

describe("authorize", () => {
  const cleanupUserIds: number[] = [];
  const cleanupOrgIds: number[] = [];

  afterEach(async () => {
    for (const id of cleanupUserIds.splice(0)) {
      await db.delete(users).where(eq(users.id, id));
    }
    for (const id of cleanupOrgIds.splice(0)) {
      await db.delete(organizations).where(eq(organizations.id, id));
    }
  });

  it("resolves the right user by email when two organizations each have a user with the same username", async () => {
    const [orgA] = await db.insert(organizations).values({ name: "Org A (auth.test)" }).returning();
    cleanupOrgIds.push(orgA.id);
    const [orgB] = await db.insert(organizations).values({ name: "Org B (auth.test)" }).returning();
    cleanupOrgIds.push(orgB.id);

    const passwordHash = await hashPassword("test-password-123");

    const [jonasA] = await db
      .insert(users)
      .values({
        organizationId: orgA.id,
        name: "Jonas A",
        username: "jonas",
        email: "jonas.a@example.com",
        passwordHash,
        role: "carpenter",
      })
      .returning();
    cleanupUserIds.push(jonasA.id);

    const [jonasB] = await db
      .insert(users)
      .values({
        organizationId: orgB.id,
        name: "Jonas B",
        username: "jonas",
        email: "jonas.b@example.com",
        passwordHash,
        role: "carpenter",
      })
      .returning();
    cleanupUserIds.push(jonasB.id);

    const result = await authorize({ email: "jonas.b@example.com", password: "test-password-123" });

    expect(result?.id).toBe(jonasB.id);
    expect(result?.organizationId).toBe(orgB.id);
  });

  it("rejects valid credentials submitted on a different organization's subdomain", async () => {
    // "other-co" is a *different* organization than the one the user below
    // belongs to - the login attempt arrives on its subdomain, not the
    // user's own, which is the mismatch under test.
    const [otherOrg] = await db
      .insert(organizations)
      .values({ name: "Other Co (auth.test)", slug: "other-co" })
      .returning();
    cleanupOrgIds.push(otherOrg.id);
    const [orgB] = await db.insert(organizations).values({ name: "Org B (auth.test)" }).returning();
    cleanupOrgIds.push(orgB.id);

    const passwordHash = await hashPassword("test-password-123");

    const [jonasB] = await db
      .insert(users)
      .values({
        organizationId: orgB.id,
        name: "Jonas B",
        username: "jonas",
        email: "jonas.b@example.com",
        passwordHash,
        role: "carpenter",
      })
      .returning();
    cleanupUserIds.push(jonasB.id);

    const fakeRequest = new Request("https://other-co.simpledesk.dk/login", {
      headers: { host: "other-co.simpledesk.dk" },
    });
    const result = await authorize(
      { email: "jonas.b@example.com", password: "test-password-123" },
      fakeRequest
    );
    expect(result).toBeNull();
  });

  it("rejects valid credentials when the subdomain resolves to no real organization (fail closed)", async () => {
    // This is the gap the credentials-callback route itself never closes:
    // middleware's host-resolution/404 logic only gates page navigation, not
    // the POST to /api/auth/callback/credentials that actually invokes
    // authorize(). A syntactically valid but unregistered subdomain must
    // still be rejected here, or the whole cross-tenant check is bypassable
    // by sending any made-up Host header straight to the API route.
    const [org] = await db.insert(organizations).values({ name: "Org D (auth.test)" }).returning();
    cleanupOrgIds.push(org.id);

    const passwordHash = await hashPassword("test-password-123");

    const [jonas] = await db
      .insert(users)
      .values({
        organizationId: org.id,
        name: "Jonas D",
        username: "jonas",
        email: "jonas.d@example.com",
        passwordHash,
        role: "carpenter",
      })
      .returning();
    cleanupUserIds.push(jonas.id);

    const fakeRequest = new Request("https://nonexistent-tenant.simpledesk.dk/login", {
      headers: { host: "nonexistent-tenant.simpledesk.dk" },
    });
    const result = await authorize(
      { email: "jonas.d@example.com", password: "test-password-123" },
      fakeRequest
    );
    expect(result).toBeNull();
  });

  it("accepts valid credentials submitted on the user's own organization subdomain", async () => {
    const [ownOrg] = await db
      .insert(organizations)
      .values({ name: "Own Co (auth.test)", slug: "own-co" })
      .returning();
    cleanupOrgIds.push(ownOrg.id);

    const passwordHash = await hashPassword("test-password-123");

    const [jonas] = await db
      .insert(users)
      .values({
        organizationId: ownOrg.id,
        name: "Jonas Own",
        username: "jonas",
        email: "jonas.own@example.com",
        passwordHash,
        role: "carpenter",
      })
      .returning();
    cleanupUserIds.push(jonas.id);

    const fakeRequest = new Request("https://own-co.simpledesk.dk/login", {
      headers: { host: "own-co.simpledesk.dk" },
    });
    const result = await authorize(
      { email: "jonas.own@example.com", password: "test-password-123" },
      fakeRequest
    );

    expect(result).not.toBeNull();
    expect(result?.id).toBe(jonas.id);
    expect(result?.name).toBe("Jonas Own");
    expect(result?.organizationId).toBe(ownOrg.id);
  });

  it("accepts valid credentials with no request (existing callers unaffected)", async () => {
    const [org] = await db.insert(organizations).values({ name: "Org C (auth.test)" }).returning();
    cleanupOrgIds.push(org.id);

    const passwordHash = await hashPassword("test-password-123");

    const [jonas] = await db
      .insert(users)
      .values({
        organizationId: org.id,
        name: "Jonas C",
        username: "jonas",
        email: "jonas.c@example.com",
        passwordHash,
        role: "carpenter",
      })
      .returning();
    cleanupUserIds.push(jonas.id);

    const result = await authorize({ email: "jonas.c@example.com", password: "test-password-123" });
    expect(result).not.toBeNull();
  });
});
