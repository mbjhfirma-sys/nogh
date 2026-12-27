import { describe, it, expect, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { organizations, quotes } from "@/db/schema";
import { createTestUser, createTestProject, createTestCustomer, deleteTestUser, deleteTestProject, deleteTestCustomer } from "@/db/test-helpers";
import { createQuote } from "./quotes";
import type { AppSession } from "./session";
import { listProjectsForApi, listCustomersForApi, listQuotesForApi } from "./public-api";

const cleanupQuotes: number[] = [];
const cleanupProjects: number[] = [];
const cleanupCustomers: number[] = [];
const cleanupUsers: number[] = [];
const cleanupOrgs: number[] = [];

afterEach(async () => {
  for (const id of cleanupQuotes.splice(0)) await db.delete(quotes).where(eq(quotes.id, id));
  for (const id of cleanupProjects.splice(0)) await deleteTestProject(id);
  for (const id of cleanupCustomers.splice(0)) await deleteTestCustomer(id);
  for (const id of cleanupUsers.splice(0)) await deleteTestUser(id);
  // Orgs last: rows above still reference their organization_id until their
  // own deletes have committed - same ordering api-keys.test.ts's own
  // "organization boundary" cleanup uses.
  for (const id of cleanupOrgs.splice(0)) await db.delete(organizations).where(eq(organizations.id, id));
});

function ownerSession(user: { id: number; organizationId: number }): AppSession {
  return { user: { id: user.id, role: "owner", organizationId: user.organizationId } };
}

async function createTestOrg(name: string) {
  const [org] = await db.insert(organizations).values({ name }).returning();
  cleanupOrgs.push(org.id);
  return org;
}

describe("listProjectsForApi", () => {
  it("returns only organization A's projects when called with A's organizationId", async () => {
    const orgA = await createTestOrg("Org A (public-api.test projects)");
    const project = await createTestProject({ organizationId: orgA.id, name: "A's project" });
    cleanupProjects.push(project.id);

    const result = await listProjectsForApi(orgA.id);

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe(project.id);
    expect(result[0].name).toBe("A's project");
  });

  it("never returns organization B's projects when called with A's organizationId, even when B has projects", async () => {
    const orgA = await createTestOrg("Org A (public-api.test projects)");
    const orgB = await createTestOrg("Org B (public-api.test projects)");
    const projectA = await createTestProject({ organizationId: orgA.id, name: "A's project" });
    cleanupProjects.push(projectA.id);
    const projectB = await createTestProject({ organizationId: orgB.id, name: "B's project" });
    cleanupProjects.push(projectB.id);

    const result = await listProjectsForApi(orgA.id);

    expect(result.find((p) => p.id === projectB.id)).toBeUndefined();
    expect(result.every((p) => p.organizationId === orgA.id)).toBe(true);
  });
});

describe("listCustomersForApi", () => {
  it("returns only organization A's customers when called with A's organizationId", async () => {
    const orgA = await createTestOrg("Org A (public-api.test customers)");
    const customer = await createTestCustomer({ organizationId: orgA.id, name: "A's customer" });
    cleanupCustomers.push(customer.id);

    const result = await listCustomersForApi(orgA.id);

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe(customer.id);
    expect(result[0].name).toBe("A's customer");
  });

  it("never returns organization B's customers when called with A's organizationId, even when B has customers", async () => {
    const orgA = await createTestOrg("Org A (public-api.test customers)");
    const orgB = await createTestOrg("Org B (public-api.test customers)");
    const customerA = await createTestCustomer({ organizationId: orgA.id, name: "A's customer" });
    cleanupCustomers.push(customerA.id);
    const customerB = await createTestCustomer({ organizationId: orgB.id, name: "B's customer" });
    cleanupCustomers.push(customerB.id);

    const result = await listCustomersForApi(orgA.id);

    expect(result.find((c) => c.id === customerB.id)).toBeUndefined();
    expect(result.every((c) => c.organizationId === orgA.id)).toBe(true);
  });
});

describe("listQuotesForApi", () => {
  it("returns only organization A's quotes when called with A's organizationId", async () => {
    const orgA = await createTestOrg("Org A (public-api.test quotes)");
    const ownerA = await createTestUser({ role: "owner", organizationId: orgA.id });
    cleanupUsers.push(ownerA.id);
    const customerA = await createTestCustomer({ organizationId: orgA.id });
    cleanupCustomers.push(customerA.id);
    const quote = await createQuote(ownerSession(ownerA), { customerId: customerA.id, title: "A's quote", lineItems: [] });
    cleanupQuotes.push(quote.id);

    const result = await listQuotesForApi(orgA.id);

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe(quote.id);
    expect(result[0].title).toBe("A's quote");
  });

  it("never returns organization B's quotes when called with A's organizationId, even when B has quotes", async () => {
    const orgA = await createTestOrg("Org A (public-api.test quotes)");
    const orgB = await createTestOrg("Org B (public-api.test quotes)");
    const ownerA = await createTestUser({ role: "owner", organizationId: orgA.id });
    cleanupUsers.push(ownerA.id);
    const ownerB = await createTestUser({ role: "owner", organizationId: orgB.id });
    cleanupUsers.push(ownerB.id);
    const customerA = await createTestCustomer({ organizationId: orgA.id });
    cleanupCustomers.push(customerA.id);
    const customerB = await createTestCustomer({ organizationId: orgB.id });
    cleanupCustomers.push(customerB.id);
    const quoteA = await createQuote(ownerSession(ownerA), { customerId: customerA.id, title: "A's quote", lineItems: [] });
    cleanupQuotes.push(quoteA.id);
    const quoteB = await createQuote(ownerSession(ownerB), { customerId: customerB.id, title: "B's quote", lineItems: [] });
    cleanupQuotes.push(quoteB.id);

    const result = await listQuotesForApi(orgA.id);

    expect(result.find((q) => q.id === quoteB.id)).toBeUndefined();
    expect(result.every((q) => q.organizationId === orgA.id)).toBe(true);
  });

  it("never includes the quote's accessToken or the responder's IP, even when set on the row", async () => {
    const orgA = await createTestOrg("Org A (public-api.test quotes secrets)");
    const ownerA = await createTestUser({ role: "owner", organizationId: orgA.id });
    cleanupUsers.push(ownerA.id);
    const customerA = await createTestCustomer({ organizationId: orgA.id });
    cleanupCustomers.push(customerA.id);
    const quote = await createQuote(ownerSession(ownerA), { customerId: customerA.id, title: "A's quote", lineItems: [] });
    cleanupQuotes.push(quote.id);
    await db
      .update(quotes)
      .set({ accessToken: "secret-token-should-never-leak", respondedByIp: "203.0.113.5" })
      .where(eq(quotes.id, quote.id));

    const [result] = await listQuotesForApi(orgA.id);

    expect(result).not.toHaveProperty("accessToken");
    expect(result).not.toHaveProperty("respondedByIp");
    expect(JSON.stringify(result)).not.toContain("secret-token-should-never-leak");
    expect(JSON.stringify(result)).not.toContain("203.0.113.5");
  });
});
