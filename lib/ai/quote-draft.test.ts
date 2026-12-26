// @vitest-environment node
import { describe, it, expect, afterEach, vi, beforeEach } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { organizations, quotes, quoteLineItems } from "@/db/schema";
import { createTestUser, deleteTestUser, createTestCustomer, deleteTestCustomer } from "@/db/test-helpers";
import { createQuote } from "@/lib/data/quotes";
import type { AppSession } from "@/lib/data/session";

const { create } = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock("@anthropic-ai/sdk", () => ({
  default: vi.fn().mockImplementation(function AnthropicMock() {
    return { messages: { create } };
  }),
}));

import { findSimilarLineItems, draftQuoteLineItems, isAiDraftingConfigured, QuoteDraftError } from "./quote-draft";

function ownerSession(user: { id: number; organizationId: number }): AppSession {
  return { user: { id: user.id, role: "owner", organizationId: user.organizationId } };
}

async function createOwnerInNewOrg(label: string) {
  const [org] = await db.insert(organizations).values({ name: label }).returning();
  const owner = await createTestUser({ role: "owner", organizationId: org.id });
  return { org, owner };
}

function textResponse(json: unknown) {
  return { content: [{ type: "text", text: JSON.stringify(json) }] };
}

const cleanupQuotes: number[] = [];
const cleanupCustomers: number[] = [];
const cleanupUsers: number[] = [];
const cleanupOrgs: number[] = [];

afterEach(async () => {
  const quoteIds = cleanupQuotes.splice(0);
  if (quoteIds.length > 0) {
    await db.delete(quoteLineItems).where(inArray(quoteLineItems.quoteId, quoteIds));
    await db.delete(quotes).where(inArray(quotes.id, quoteIds));
  }
  for (const id of cleanupCustomers.splice(0)) await deleteTestCustomer(id);
  for (const id of cleanupUsers.splice(0)) await deleteTestUser(id);
  for (const id of cleanupOrgs.splice(0)) await db.delete(organizations).where(eq(organizations.id, id));
  vi.unstubAllEnvs();
});

describe("findSimilarLineItems", () => {
  it("finds past line items in the same organization matching the description", async () => {
    const { org, owner } = await createOwnerInNewOrg("AI Draft Test Org A");
    cleanupOrgs.push(org.id);
    cleanupUsers.push(owner.id);
    const customer = await createTestCustomer({ organizationId: org.id });
    cleanupCustomers.push(customer.id);

    const quote = await createQuote(ownerSession(owner), {
      customerId: customer.id,
      title: "Tilbud",
      lineItems: [{ description: "Gulvbrædder, eg", quantity: 1, costPricePerUnit: 100, sellPricePerUnit: 150 }],
    });
    cleanupQuotes.push(quote.id);

    const matches = await findSimilarLineItems(org.id, "gulvbrædder");
    expect(matches.some((m) => m.description === "Gulvbrædder, eg")).toBe(true);
  });

  it("never returns another organization's line items", async () => {
    const { org: ownOrg, owner: ownOwner } = await createOwnerInNewOrg("AI Draft Test Org B");
    cleanupOrgs.push(ownOrg.id);
    cleanupUsers.push(ownOwner.id);
    const ownCustomer = await createTestCustomer({ organizationId: ownOrg.id });
    cleanupCustomers.push(ownCustomer.id);

    const { org: otherOrg, owner: otherOwner } = await createOwnerInNewOrg("AI Draft Test Org C");
    cleanupOrgs.push(otherOrg.id);
    cleanupUsers.push(otherOwner.id);
    const otherCustomer = await createTestCustomer({ organizationId: otherOrg.id });
    cleanupCustomers.push(otherCustomer.id);

    const otherQuote = await createQuote(ownerSession(otherOwner), {
      customerId: otherCustomer.id,
      title: "Tilbud",
      lineItems: [{ description: "Gulvbrædder, eg", quantity: 1, costPricePerUnit: 100, sellPricePerUnit: 150 }],
    });
    cleanupQuotes.push(otherQuote.id);

    const matches = await findSimilarLineItems(ownOrg.id, "gulvbrædder");
    expect(matches.every((m) => m.organizationId === ownOrg.id)).toBe(true);
    expect(matches).toHaveLength(0);
  });

  it("returns an empty array when the job description has no words long enough to search on", async () => {
    const matches = await findSimilarLineItems(1, "a b");
    expect(matches).toEqual([]);
  });
});

describe("draftQuoteLineItems", () => {
  beforeEach(() => create.mockReset());

  it("throws QuoteDraftError when ANTHROPIC_API_KEY is unset", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    await expect(draftQuoteLineItems(1, "Nyt badeværelse")).rejects.toThrow(QuoteDraftError);
    expect(create).not.toHaveBeenCalled();
  });

  it("returns needsPricing: true, zero-priced lines when there is no matching history", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
    const { org, owner } = await createOwnerInNewOrg("AI Draft Test Org D");
    cleanupOrgs.push(org.id);
    cleanupUsers.push(owner.id);

    create.mockResolvedValueOnce(
      textResponse([
        {
          description: "Nyt badeværelse - fliser",
          category: "Materialer",
          quantity: 10,
          unit: "m2",
          costPricePerUnit: 250,
          sellPricePerUnit: 400,
          sectionName: "Materialer",
          needsPricing: false,
        },
      ])
    );

    const lines = await draftQuoteLineItems(org.id, "Nyt badeværelse");
    expect(lines).toHaveLength(1);
    expect(lines[0].needsPricing).toBe(true);
    expect(lines[0].costPricePerUnit).toBe(0);
    expect(lines[0].sellPricePerUnit).toBe(0);
  });

  it("passes the model's needsPricing/prices through unchanged when there is matching history", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
    const { org, owner } = await createOwnerInNewOrg("AI Draft Test Org E");
    cleanupOrgs.push(org.id);
    cleanupUsers.push(owner.id);
    const customer = await createTestCustomer({ organizationId: org.id });
    cleanupCustomers.push(customer.id);
    const quote = await createQuote(ownerSession(owner), {
      customerId: customer.id,
      title: "Tilbud",
      lineItems: [{ description: "Gulvbrædder, eg", quantity: 1, costPricePerUnit: 100, sellPricePerUnit: 150 }],
    });
    cleanupQuotes.push(quote.id);

    create.mockResolvedValueOnce(
      textResponse([
        {
          description: "Gulvbrædder, eg",
          category: null,
          quantity: 20,
          unit: "m2",
          costPricePerUnit: 100,
          sellPricePerUnit: 150,
          sectionName: null,
          needsPricing: false,
        },
      ])
    );

    const lines = await draftQuoteLineItems(org.id, "gulvbrædder");
    expect(lines[0].needsPricing).toBe(false);
    expect(lines[0].sellPricePerUnit).toBe(150);
  });

  it("retries once on a response that fails schema validation, then throws QuoteDraftError", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
    create.mockResolvedValue(textResponse({ not: "an array" }));

    await expect(draftQuoteLineItems(1, "Nyt badeværelse")).rejects.toThrow(QuoteDraftError);
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("retries once when the response isn't valid JSON at all, then throws QuoteDraftError", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
    create.mockResolvedValue({ content: [{ type: "text", text: "not json" }] });

    await expect(draftQuoteLineItems(1, "Nyt badeværelse")).rejects.toThrow(QuoteDraftError);
    expect(create).toHaveBeenCalledTimes(2);
  });
});

describe("isAiDraftingConfigured", () => {
  it("is false when ANTHROPIC_API_KEY is unset", () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    expect(isAiDraftingConfigured()).toBe(false);
  });

  it("is true when ANTHROPIC_API_KEY is set", () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
    expect(isAiDraftingConfigured()).toBe(true);
  });
});
