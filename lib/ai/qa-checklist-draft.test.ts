import { describe, it, expect, afterEach, vi } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { createTestUser, createTestProject, createTestCustomer, deleteTestUser, deleteTestProject, deleteTestCustomer } from "@/db/test-helpers";
import { quotes, quoteLineItems } from "@/db/schema";
import { db } from "@/db";
import { draftQaChecklistItems, QA_CHECKLIST_DRAFT_NOT_CONFIGURED } from "./qa-checklist-draft";
import { createQuote } from "../data/quotes";
import type { AppSession } from "../data/session";

const mockCreate = vi.fn();
vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    messages = { create: mockCreate };
  },
}));

const cleanupUsers: number[] = [];
const cleanupProjects: number[] = [];
const cleanupCustomers: number[] = [];
const cleanupQuotes: number[] = [];

afterEach(async () => {
  const quoteIds = cleanupQuotes.splice(0);
  if (quoteIds.length > 0) {
    await db.delete(quoteLineItems).where(inArray(quoteLineItems.quoteId, quoteIds));
    await db.delete(quotes).where(inArray(quotes.id, quoteIds));
  }
  await Promise.all(cleanupProjects.splice(0).map(deleteTestProject));
  await Promise.all(cleanupCustomers.splice(0).map(deleteTestCustomer));
  await Promise.all(cleanupUsers.splice(0).map(deleteTestUser));
  vi.unstubAllEnvs();
  mockCreate.mockReset();
});

function sessionFor(user: { id: number; organizationId: number }): AppSession {
  return { user: { id: user.id, role: "owner", organizationId: user.organizationId } };
}

describe("draftQaChecklistItems", () => {
  it("returns { noQuote: true } when the project has no originating quote", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const project = await createTestProject({ organizationId: owner.organizationId });
    cleanupProjects.push(project.id);

    const result = await draftQaChecklistItems(owner.organizationId, project.id);
    expect(result).toEqual({ noQuote: true });
  });

  it("drafts checklist items grounded in the project's originating quote's line items", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);
    const project = await createTestProject({ organizationId: owner.organizationId });
    cleanupProjects.push(project.id);

    const quote = await createQuote(sessionFor(owner), {
      customerId: customer.id,
      title: "Tilbud på terrasse",
      lineItems: [
        { description: "Gulvbrædder, eg", quantity: 20, costPricePerUnit: 100, sellPricePerUnit: 150 },
        { description: "Isolering", quantity: 5, costPricePerUnit: 50, sellPricePerUnit: 80 },
      ],
    });
    cleanupQuotes.push(quote.id);
    // Simulates what acceptQuoteByToken writes back onto the quote once a
    // customer accepts it - the real reverse link draftQaChecklistItems
    // looks up. A direct write is enough here: draftQaChecklistItems only
    // ever reads quotes.projectId, never how it got set.
    await db.update(quotes).set({ projectId: project.id }).where(eq(quotes.id, quote.id));

    vi.stubEnv("ANTHROPIC_API_KEY", "sk-test");
    mockCreate.mockResolvedValueOnce({
      content: [
        {
          type: "text",
          text: JSON.stringify([
            { description: "Tjek gulvbrædder er lagt plant" },
            { description: "Tjek isolering dækker hele fladen" },
          ]),
        },
      ],
    });

    const result = await draftQaChecklistItems(owner.organizationId, project.id);
    expect(Array.isArray(result) ? result.length : 0).toBeGreaterThan(0);
    expect(mockCreate).toHaveBeenCalledTimes(1);
  });

  it("throws the same configuration error as quote-draft when ANTHROPIC_API_KEY is unset", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);
    const project = await createTestProject({ organizationId: owner.organizationId });
    cleanupProjects.push(project.id);

    const quote = await createQuote(sessionFor(owner), {
      customerId: customer.id,
      title: "Tilbud",
      lineItems: [{ description: "Træ", quantity: 1, costPricePerUnit: 10, sellPricePerUnit: 20 }],
    });
    cleanupQuotes.push(quote.id);
    await db.update(quotes).set({ projectId: project.id }).where(eq(quotes.id, quote.id));

    vi.stubEnv("ANTHROPIC_API_KEY", "");
    await expect(draftQaChecklistItems(owner.organizationId, project.id)).rejects.toThrow(QA_CHECKLIST_DRAFT_NOT_CONFIGURED);
    expect(mockCreate).not.toHaveBeenCalled();
  });
});
