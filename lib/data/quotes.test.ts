// renderQuotePdf (called for real by sendQuote below, never mocked per the
// task brief) needs real Node streams/Buffer semantics - this project's
// default jsdom test environment silently corrupts its renderToBuffer
// output, same issue lib/quote-pdf.test.ts's own pragma works around.
// @vitest-environment node
import { describe, it, expect, afterEach, vi } from "vitest";
import { eq, inArray } from "drizzle-orm";
import {
  createTestUser,
  deleteTestUser,
  createTestCustomer,
  deleteTestCustomer,
  deleteAllAssignmentsForProject,
  deleteTestProject,
  deleteTestWebhookSubscription,
} from "@/db/test-helpers";
import { quotes, quoteLineItems, organizations, customers, customerCommunications, projects } from "@/db/schema";
import { db } from "@/db";
import {
  createQuote,
  getQuoteDetail,
  listQuotes,
  updateQuoteDraft,
  createNewVersion,
  listQuoteVersions,
  duplicateQuote,
  sendQuote,
  getQuoteByToken,
  recordQuoteView,
  acceptQuoteByToken,
  rejectQuoteByToken,
  getOverdueQuoteFollowUps,
  QUOTE_FOLLOW_UP_DELAY_DAYS,
} from "./quotes";
import { createCustomerAddress } from "./customers";
import { deleteProject } from "./projects";
import { createWebhookSubscription } from "./webhooks";
import { copenhagenDateString } from "@/lib/time";
import type { AppSession } from "./session";

const cleanupQuotes: number[] = [];
const cleanupCustomers: number[] = [];
const cleanupUsers: number[] = [];
const cleanupOrgs: number[] = [];
// Projects created via acceptQuoteByToken (which calls createProject) -
// cleaned up after cleanupQuotes below (a quote's own projectId references
// the project, so the quote row must go first) and before cleanupCustomers
// (a project references customerId/customerAddressId).
const cleanupProjects: number[] = [];
const cleanupSubscriptions: number[] = [];

// Same reasoning as lib/data/webhooks.test.ts: the Neon HTTP driver issues
// every DB query via fetch() too, so acceptQuoteByToken's own DB work (and
// the webhook delivery it now triggers) must bypass this mock for anything
// bound for Neon's API.
const realFetch = globalThis.fetch;
const webhookFetchMock = vi.fn();
function webhookFetchStub(url: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) {
  if (typeof url === "string" && url.includes("neon.tech")) {
    return realFetch(url, init);
  }
  return webhookFetchMock(url, init);
}

afterEach(async () => {
  for (const ids of [cleanupQuotes.splice(0)]) {
    if (ids.length === 0) continue;
    await db.delete(quoteLineItems).where(inArray(quoteLineItems.quoteId, ids));
    await db.delete(quotes).where(inArray(quotes.id, ids));
  }
  for (const id of cleanupProjects.splice(0)) {
    // createProject auto-assigns every active carpenter in the organization
    // to the new project (lib/data/projects.ts) - clear those rows first,
    // same convention lib/data/extra-work.test.ts and
    // lib/data/cross-tenant-isolation.test.ts already use for projects
    // created the same way.
    await deleteAllAssignmentsForProject(id);
    await deleteTestProject(id);
  }
  const customerIds = cleanupCustomers.splice(0);
  // customer_communications has no cleanup in deleteTestCustomer (same gap
  // lib/data/customer-communications.test.ts's own afterEach works around) -
  // remove any row sendQuote logged for these customers first.
  if (customerIds.length > 0) {
    await db.delete(customerCommunications).where(inArray(customerCommunications.customerId, customerIds));
  }
  for (const id of customerIds) await deleteTestCustomer(id);
  for (const id of cleanupSubscriptions.splice(0)) await deleteTestWebhookSubscription(id);
  for (const id of cleanupUsers.splice(0)) await deleteTestUser(id);
  // Orgs last: users/customers above still reference their organization_id
  // row until their own deletes above have committed.
  for (const id of cleanupOrgs.splice(0)) await db.delete(organizations).where(eq(organizations.id, id));

  vi.doUnmock("@/lib/email");
  vi.unstubAllGlobals();
  webhookFetchMock.mockReset();
});

/**
 * Sets a quote straight to "sent" with a known accessToken, bypassing
 * sendQuote/email entirely - the getQuoteByToken/acceptQuoteByToken/
 * rejectQuoteByToken tests below only need a sent quote with a specific
 * token to exist, not to exercise the send flow itself (sendQuote's own
 * describe block below already covers that, including that accessToken
 * really is the value a real send produces). Same direct-db.update
 * convention this file's other describe block already uses for status
 * transitions it isn't itself testing (e.g. "creates a second version of a
 * sent quote").
 */
async function markQuoteSent(quoteId: number, token: string) {
  const [row] = await db
    .update(quotes)
    .set({ status: "sent", accessToken: token, sentAt: new Date() })
    .where(eq(quotes.id, quoteId))
    .returning();
  return row;
}

/**
 * Shared by describe("sendQuote") and describe("public token-based
 * access") below - both need the real sendQuote with email mocked out,
 * the latter specifically for Review Focus item 1 (supersession is only
 * genuinely exercised by calling the real production sendQuote twice, not
 * by simulating its effect with a raw db.update).
 */
async function importMockedSendQuote(result: { ok: true; providerMessageId: string } | { ok: false; error: string }) {
  vi.resetModules();
  // A distinct providerMessageId per call, not the fixed one passed in -
  // customer_communications.providerMessageId is unique, and a resend
  // test calls sendQuote (so sendEmail) twice for the same customer.
  let callCount = 0;
  const sendEmailMock = vi.fn().mockImplementation(async () =>
    result.ok ? { ...result, providerMessageId: `${result.providerMessageId}-${++callCount}` } : result
  );
  vi.doMock("@/lib/email", () => ({ sendEmail: sendEmailMock }));
  const mod = await import("./quotes");
  return {
    sendEmailMock,
    sendQuote: mod.sendQuote,
    createQuote: mod.createQuote,
    getQuoteByToken: mod.getQuoteByToken,
    sendQuoteFollowUp: mod.sendQuoteFollowUp,
  };
}

function ownerSession(user: { id: number; organizationId: number }): AppSession {
  return { user: { id: user.id, role: "owner", organizationId: user.organizationId } };
}
function carpenterSession(user: { id: number; organizationId: number }): AppSession {
  return { user: { id: user.id, role: "carpenter", organizationId: user.organizationId } };
}

// createTestUser({ role: "owner" }) with no organizationId override resolves
// through db/test-helpers.ts's memoized getDefaultOrganizationId() - two such
// calls land in the SAME organization, not different ones. Any test that
// sweeps a broad, org-wide read (listQuotes, the quoteNumber sequence) needs
// its own dedicated organization instead - same convention lib/data/customers.test.ts
// and lib/data/tasks.test.ts already use for their own "organization boundary" blocks.
async function createOwnerInNewOrg(cleanupOrgs: number[], cleanupUsers: number[], label: string) {
  const [org] = await db.insert(organizations).values({ name: label }).returning();
  cleanupOrgs.push(org.id);
  const owner = await createTestUser({ role: "owner", organizationId: org.id });
  cleanupUsers.push(owner.id);
  return owner;
}

describe("quotes data layer", () => {
  it("creates a quote with two line items, and getQuoteDetail returns both", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);
    const session = ownerSession(owner);

    const quote = await createQuote(session, {
      customerId: customer.id,
      title: "Tilbud på køkken",
      lineItems: [
        { description: "Materialer", quantity: 10, costPricePerUnit: 100, sellPricePerUnit: 150 },
        { description: "Arbejdsløn", quantity: 5, unit: "timer", costPricePerUnit: 300, sellPricePerUnit: 450 },
      ],
    });
    cleanupQuotes.push(quote.id);

    expect(quote.status).toBe("draft");
    expect(quote.version).toBe(1);
    expect(quote.quoteNumber).toMatch(/^\d{4}-\d{4}$/);
    expect(quote.customerId).toBe(customer.id);

    const detail = await getQuoteDetail(session, quote.id);
    expect(detail.lineItems).toHaveLength(2);
    expect(detail.lineItems.map((l) => l.description).sort()).toEqual(["Arbejdsløn", "Materialer"]);
  });

  it("creates a quote with a sectioned, unpriced line item, defaulting template and viewCount", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);
    const session = ownerSession(owner);

    const quote = await createQuote(session, {
      customerId: customer.id,
      title: "Tilbud med sektion",
      lineItems: [
        {
          description: "Gulvbrædder",
          category: null,
          quantity: 10,
          unit: "m2",
          costPricePerUnit: 0,
          sellPricePerUnit: 0,
          sectionName: "Materialer",
          needsPricing: true,
        },
      ],
    });
    cleanupQuotes.push(quote.id);

    expect(quote.template).toBe("standard");
    expect(quote.viewCount).toBe(0);
    expect(quote.lastViewedAt).toBeNull();

    const detail = await getQuoteDetail(session, quote.id);
    expect(detail.lineItems[0].sectionName).toBe("Materialer");
    expect(detail.lineItems[0].needsPricing).toBe(true);
  });

  it("rejects a customerId belonging to a different organization, and inserts no row", async () => {
    const ownerA = await createTestUser({ role: "owner" });
    cleanupUsers.push(ownerA.id);
    const ownerB = await createOwnerInNewOrg(cleanupOrgs, cleanupUsers, "Org B (quotes.test createQuote customerId)");
    const customerB = await createTestCustomer({ organizationId: ownerB.organizationId });
    cleanupCustomers.push(customerB.id);

    await expect(
      createQuote(ownerSession(ownerA), { customerId: customerB.id, title: "x", lineItems: [] })
    ).rejects.toThrow();

    const rows = await db.select().from(quotes).where(eq(quotes.customerId, customerB.id));
    expect(rows).toHaveLength(0);
  });

  it("rejects a customerAddressId that belongs to a different customer than the given customerId, and inserts no row", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const session = ownerSession(owner);
    const customerA = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customerA.id);
    const customerB = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customerB.id);
    const addressB = await createCustomerAddress(session, customerB.id, { address: "Fejlvej 1" });

    await expect(
      createQuote(session, { customerId: customerA.id, customerAddressId: addressB.id, title: "x", lineItems: [] })
    ).rejects.toThrow("Adressen tilhører ikke den valgte kunde");

    const rows = await db.select().from(quotes).where(eq(quotes.customerId, customerA.id));
    expect(rows).toHaveLength(0);
  });

  it("gives sequential quoteNumbers per organization per year, independently per organization", async () => {
    const year = copenhagenDateString(new Date()).slice(0, 4);
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);
    const session = ownerSession(owner);

    const q1 = await createQuote(session, { customerId: customer.id, title: "Et", lineItems: [] });
    cleanupQuotes.push(q1.id);
    const q2 = await createQuote(session, { customerId: customer.id, title: "To", lineItems: [] });
    cleanupQuotes.push(q2.id);

    expect(q1.quoteNumber.startsWith(`${year}-`)).toBe(true);
    const n1 = parseInt(q1.quoteNumber.split("-")[1], 10);
    const n2 = parseInt(q2.quoteNumber.split("-")[1], 10);
    expect(n2).toBe(n1 + 1);

    const ownerB = await createOwnerInNewOrg(cleanupOrgs, cleanupUsers, "Org B (quotes.test sequence)");
    const customerB = await createTestCustomer({ organizationId: ownerB.organizationId });
    cleanupCustomers.push(customerB.id);
    const qB = await createQuote(ownerSession(ownerB), { customerId: customerB.id, title: "B", lineItems: [] });
    cleanupQuotes.push(qB.id);

    expect(qB.quoteNumber).toBe(`${year}-0001`);
  });

  it("prefixes quoteNumber with the Copenhagen year, not the server's own, around New Year", async () => {
    const owner = await createOwnerInNewOrg(cleanupOrgs, cleanupUsers, "Org (quotes.test year boundary)");
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);

    // A UTC server, 30 minutes into the new year in Copenhagen (UTC+1).
    const originalTZ = process.env.TZ;
    process.env.TZ = "UTC";
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2030-12-31T23:30:00Z") });
    try {
      expect(new Date().getFullYear()).toBe(2030);
      const quote = await createQuote(ownerSession(owner), { customerId: customer.id, title: "Nytår", lineItems: [] });
      cleanupQuotes.push(quote.id);
      expect(quote.quoteNumber).toBe("2031-0001");
    } finally {
      vi.useRealTimers();
      if (originalTZ === undefined) delete process.env.TZ;
      else process.env.TZ = originalTZ;
    }
  });

  it("updates a draft's title and replaces its line items entirely", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);
    const session = ownerSession(owner);

    const quote = await createQuote(session, {
      customerId: customer.id,
      title: "Oprindelig titel",
      lineItems: [
        { description: "A", quantity: 1, costPricePerUnit: 10, sellPricePerUnit: 20 },
        { description: "B", quantity: 1, costPricePerUnit: 10, sellPricePerUnit: 20 },
        { description: "C", quantity: 1, costPricePerUnit: 10, sellPricePerUnit: 20 },
      ],
    });
    cleanupQuotes.push(quote.id);

    const updated = await updateQuoteDraft(session, quote.id, {
      title: "Ny titel",
      lineItems: [{ description: "Kun denne", quantity: 2, costPricePerUnit: 50, sellPricePerUnit: 80 }],
    });
    expect(updated.title).toBe("Ny titel");

    const detail = await getQuoteDetail(session, quote.id);
    expect(detail.lineItems).toHaveLength(1);
    expect(detail.lineItems[0].description).toBe("Kun denne");
  });

  it("refuses to update a quote that isn't a draft, and changes nothing", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);
    const session = ownerSession(owner);

    const quote = await createQuote(session, {
      customerId: customer.id,
      title: "Original",
      lineItems: [{ description: "A", quantity: 1, costPricePerUnit: 10, sellPricePerUnit: 20 }],
    });
    cleanupQuotes.push(quote.id);
    await db.update(quotes).set({ status: "sent" }).where(eq(quotes.id, quote.id));

    await expect(updateQuoteDraft(session, quote.id, { title: "Hacked", lineItems: [] })).rejects.toThrow(
      "Kun kladder kan redigeres"
    );

    const detail = await getQuoteDetail(session, quote.id);
    expect(detail.title).toBe("Original");
    expect(detail.lineItems).toHaveLength(1);
  });

  it("updateQuoteDraft throws and leaves line items untouched when the quote stops being a draft after its initial read", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);
    const session = ownerSession(owner);

    const quote = await createQuote(session, {
      customerId: customer.id,
      title: "Original",
      lineItems: [{ description: "A", quantity: 1, costPricePerUnit: 10, sellPricePerUnit: 20 }],
    });
    cleanupQuotes.push(quote.id);
    await db.update(quotes).set({ status: "sent" }).where(eq(quotes.id, quote.id));

    // The function's own first read gets the row as it was before that
    // update, i.e. a send that lands between its read and its write - without
    // this the early status check would throw and the write guard would never
    // be reached.
    const staleRead = { from: () => ({ where: () => ({ limit: async () => [quote] }) }) };
    const selectSpy = vi.spyOn(db, "select").mockImplementationOnce(() => staleRead as never);
    try {
      await expect(
        updateQuoteDraft(session, quote.id, {
          title: "Hacked",
          lineItems: [{ description: "B", quantity: 9, costPricePerUnit: 1, sellPricePerUnit: 1 }],
        })
      ).rejects.toThrow("Kun kladder kan redigeres");
      expect(selectSpy).toHaveBeenCalled();
    } finally {
      selectSpy.mockRestore();
    }

    const detail = await getQuoteDetail(session, quote.id);
    expect(detail.title).toBe("Original");
    expect(detail.lineItems.map((item) => item.description)).toEqual(["A"]);
  });

  it("lists only the caller's organization's quotes, newest first", async () => {
    const owner = await createOwnerInNewOrg(cleanupOrgs, cleanupUsers, "Org (quotes.test listQuotes)");
    const session = ownerSession(owner);
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);

    const ids: number[] = [];
    for (const title of ["Første", "Anden", "Tredje"]) {
      const q = await createQuote(session, { customerId: customer.id, title, lineItems: [] });
      cleanupQuotes.push(q.id);
      ids.unshift(q.id);
    }

    const ownerB = await createOwnerInNewOrg(cleanupOrgs, cleanupUsers, "Org B (quotes.test listQuotes)");
    const customerB = await createTestCustomer({ organizationId: ownerB.organizationId });
    cleanupCustomers.push(customerB.id);
    const qB = await createQuote(ownerSession(ownerB), { customerId: customerB.id, title: "B", lineItems: [] });
    cleanupQuotes.push(qB.id);

    const list = await listQuotes(session);
    expect(list.map((q) => q.id)).toEqual(ids);
  });

  it("throws the same not-found error whether a quote id doesn't exist or belongs to another organization", async () => {
    const ownerA = await createTestUser({ role: "owner" });
    cleanupUsers.push(ownerA.id);
    const ownerB = await createOwnerInNewOrg(cleanupOrgs, cleanupUsers, "Org B (quotes.test getQuoteDetail)");
    const customerB = await createTestCustomer({ organizationId: ownerB.organizationId });
    cleanupCustomers.push(customerB.id);
    const quoteB = await createQuote(ownerSession(ownerB), { customerId: customerB.id, title: "B", lineItems: [] });
    cleanupQuotes.push(quoteB.id);

    await expect(getQuoteDetail(ownerSession(ownerA), 999999999)).rejects.toThrow("Quote not found");
    await expect(getQuoteDetail(ownerSession(ownerA), quoteB.id)).rejects.toThrow("Quote not found");
  });

  it("rejects a carpenter session for every quote mutation and read", async () => {
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const customer = await createTestCustomer({ organizationId: carpenter.organizationId });
    cleanupCustomers.push(customer.id);

    await expect(
      createQuote(carpenterSession(carpenter), { customerId: customer.id, title: "x", lineItems: [] })
    ).rejects.toThrow("Not authorized");
    await expect(listQuotes(carpenterSession(carpenter))).rejects.toThrow("Not authorized");
    await expect(getQuoteDetail(carpenterSession(carpenter), 1)).rejects.toThrow("Not authorized");
    await expect(
      updateQuoteDraft(carpenterSession(carpenter), 1, { title: "x", lineItems: [] })
    ).rejects.toThrow("Not authorized");
  });

  it("creates a second version of a sent quote, with its own copy of the line items", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);
    const session = ownerSession(owner);

    const original = await createQuote(session, {
      customerId: customer.id,
      title: "Tilbud på tag",
      lineItems: [{ description: "Tagsten", quantity: 100, costPricePerUnit: 20, sellPricePerUnit: 35 }],
    });
    cleanupQuotes.push(original.id);
    await db.update(quotes).set({ status: "sent" }).where(eq(quotes.id, original.id));

    const v2 = await createNewVersion(session, original.id);
    cleanupQuotes.push(v2.id);

    expect(v2.id).not.toBe(original.id);
    expect(v2.quoteNumber).toBe(original.quoteNumber);
    expect(v2.version).toBe(2);
    expect(v2.status).toBe("draft");

    const v2Detail = await getQuoteDetail(session, v2.id);
    expect(v2Detail.lineItems).toHaveLength(1);
    expect(v2Detail.lineItems[0].description).toBe("Tagsten");

    // Editing the new version's lines must not touch the original's.
    await updateQuoteDraft(session, v2.id, {
      title: v2.title,
      lineItems: [{ description: "Ændret", quantity: 1, costPricePerUnit: 1, sellPricePerUnit: 2 }],
    });
    const originalDetail = await getQuoteDetail(session, original.id);
    expect(originalDetail.lineItems).toHaveLength(1);
    expect(originalDetail.lineItems[0].description).toBe("Tagsten");
  });

  it("createNewVersion carries sectionName and needsPricing forward", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);
    const session = ownerSession(owner);

    const original = await createQuote(session, {
      customerId: customer.id,
      title: "Tilbud med sektion til ny version",
      lineItems: [
        { description: "Materialer", quantity: 1, costPricePerUnit: 100, sellPricePerUnit: 150, sectionName: "Materialer", needsPricing: false },
      ],
    });
    cleanupQuotes.push(original.id);
    await db.update(quotes).set({ status: "sent" }).where(eq(quotes.id, original.id));

    const v2 = await createNewVersion(session, original.id);
    cleanupQuotes.push(v2.id);

    const v2Detail = await getQuoteDetail(session, v2.id);
    expect(v2Detail.lineItems[0].sectionName).toBe("Materialer");
    expect(v2Detail.lineItems[0].needsPricing).toBe(false);
  });

  it("createNewVersion on a sent quote revokes the source's access token and follow-up", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);
    const session = ownerSession(owner);

    const original = await createQuote(session, {
      customerId: customer.id,
      title: "Tilbud der afløses",
      lineItems: [{ description: "Træ", quantity: 1, costPricePerUnit: 100, sellPricePerUnit: 150 }],
    });
    cleanupQuotes.push(original.id);
    await markQuoteSent(original.id, "tok-superseded-by-version");
    await db.update(quotes).set({ followUpAt: new Date() }).where(eq(quotes.id, original.id));

    const v2 = await createNewVersion(session, original.id);
    cleanupQuotes.push(v2.id);

    const [source] = await db.select().from(quotes).where(eq(quotes.id, original.id));
    expect(source.status).toBe("sent");
    expect(source.accessToken).toBeNull();
    expect(source.followUpAt).toBeNull();
    await expect(acceptQuoteByToken("tok-superseded-by-version", "Kunde", "10.0.0.9")).rejects.toThrow();
  });

  it("createNewVersion revokes the source's token even when it has no line items to copy", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);
    const session = ownerSession(owner);

    const original = await createQuote(session, { customerId: customer.id, title: "Uden linjer", lineItems: [] });
    cleanupQuotes.push(original.id);
    await markQuoteSent(original.id, "tok-superseded-no-lines");

    const v2 = await createNewVersion(session, original.id);
    cleanupQuotes.push(v2.id);

    expect(v2.version).toBe(2);
    const [source] = await db.select().from(quotes).where(eq(quotes.id, original.id));
    expect(source.accessToken).toBeNull();
  });

  it("createNewVersion from an older version continues after the newest one, and revokes a newer version still out with the customer", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);
    const session = ownerSession(owner);

    const v1 = await createQuote(session, { customerId: customer.id, title: "Forgrenet", lineItems: [] });
    cleanupQuotes.push(v1.id);
    await markQuoteSent(v1.id, "tok-branch-v1");
    const v2 = await createNewVersion(session, v1.id);
    cleanupQuotes.push(v2.id);
    await markQuoteSent(v2.id, "tok-branch-v2");

    const v3 = await createNewVersion(session, v1.id);
    cleanupQuotes.push(v3.id);

    expect(v3.version).toBe(3);
    // Otherwise v2 and v3 could both be accepted, creating two projects.
    expect(await getQuoteByToken("tok-branch-v2")).toBeNull();
  });

  it("createNewVersion never revokes another customer's link, even if a numbering race gave both quotes the same number", async () => {
    const owner = await createOwnerInNewOrg(cleanupOrgs, cleanupUsers, "Org (quotes.test duplicate quoteNumber)");
    const customerA = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customerA.id);
    const customerB = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customerB.id);
    const session = ownerSession(owner);

    const quoteA = await createQuote(session, { customerId: customerA.id, title: "A", lineItems: [] });
    cleanupQuotes.push(quoteA.id);
    const quoteB = await createQuote(session, { customerId: customerB.id, title: "B", lineItems: [] });
    cleanupQuotes.push(quoteB.id);
    await db.update(quotes).set({ quoteNumber: quoteA.quoteNumber }).where(eq(quotes.id, quoteB.id));
    await markQuoteSent(quoteA.id, "tok-same-number-a");
    await markQuoteSent(quoteB.id, "tok-same-number-b");

    const v2 = await createNewVersion(session, quoteA.id);
    cleanupQuotes.push(v2.id);

    expect(await getQuoteByToken("tok-same-number-a")).toBeNull();
    expect((await getQuoteByToken("tok-same-number-b"))?.id).toBe(quoteB.id);
  });

  it.each(["accepted", "rejected"] as const)(
    "createNewVersion leaves an already-%s source's access token untouched",
    async (status) => {
      const owner = await createTestUser({ role: "owner" });
      cleanupUsers.push(owner.id);
      const customer = await createTestCustomer({ organizationId: owner.organizationId });
      cleanupCustomers.push(customer.id);
      const session = ownerSession(owner);

      const original = await createQuote(session, { customerId: customer.id, title: "Besvaret", lineItems: [] });
      cleanupQuotes.push(original.id);
      await markQuoteSent(original.id, `tok-version-of-${status}`);
      await db.update(quotes).set({ status }).where(eq(quotes.id, original.id));

      const v2 = await createNewVersion(session, original.id);
      cleanupQuotes.push(v2.id);

      const [source] = await db.select().from(quotes).where(eq(quotes.id, original.id));
      expect(source.status).toBe(status);
      expect(source.accessToken).toBe(`tok-version-of-${status}`);
    }
  );

  it("refuses to create a new version of a draft quote", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);
    const session = ownerSession(owner);

    const draft = await createQuote(session, { customerId: customer.id, title: "Udkast", lineItems: [] });
    cleanupQuotes.push(draft.id);

    await expect(createNewVersion(session, draft.id)).rejects.toThrow();

    const rows = await db.select().from(quotes).where(eq(quotes.quoteNumber, draft.quoteNumber));
    expect(rows).toHaveLength(1);
  });

  it("lists all versions of a quoteNumber oldest-first, scoped to the caller's organization", async () => {
    const owner = await createOwnerInNewOrg(cleanupOrgs, cleanupUsers, "Org (quotes.test listQuoteVersions)");
    const session = ownerSession(owner);
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);

    const v1 = await createQuote(session, { customerId: customer.id, title: "V1", lineItems: [] });
    cleanupQuotes.push(v1.id);
    await db.update(quotes).set({ status: "sent" }).where(eq(quotes.id, v1.id));
    const v2 = await createNewVersion(session, v1.id);
    cleanupQuotes.push(v2.id);

    // A second organization's quote happens to collide on the same bare
    // quoteNumber string - quoteNumber is only unique per-organization-per-year.
    const ownerB = await createOwnerInNewOrg(cleanupOrgs, cleanupUsers, "Org B (quotes.test listQuoteVersions)");
    const customerB = await createTestCustomer({ organizationId: ownerB.organizationId });
    cleanupCustomers.push(customerB.id);
    const [collidingB] = await db
      .insert(quotes)
      .values({
        organizationId: ownerB.organizationId,
        customerId: customerB.id,
        quoteNumber: v1.quoteNumber,
        title: "Collision",
      })
      .returning();
    cleanupQuotes.push(collidingB.id);

    const versions = await listQuoteVersions(session, v1.quoteNumber);
    expect(versions.map((q) => q.id)).toEqual([v1.id, v2.id]);

    const versionsB = await listQuoteVersions(ownerSession(ownerB), v1.quoteNumber);
    expect(versionsB.map((q) => q.id)).toEqual([collidingB.id]);
  });

  it("duplicates a quote to the same or a different customer, and rejects a target customer in another organization", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const session = ownerSession(owner);
    const customerA = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customerA.id);
    const customerSame = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customerSame.id);

    const source = await createQuote(session, {
      customerId: customerA.id,
      title: "Tilbud til genbrug",
      discountPercent: 5,
      lineItems: [{ description: "Materialer", quantity: 3, costPricePerUnit: 10, sellPricePerUnit: 15 }],
    });
    cleanupQuotes.push(source.id);

    const sameCustomerCopy = await duplicateQuote(session, source.id, customerA.id);
    cleanupQuotes.push(sameCustomerCopy.id);
    expect(sameCustomerCopy.id).not.toBe(source.id);
    expect(sameCustomerCopy.quoteNumber).not.toBe(source.quoteNumber);
    expect(sameCustomerCopy.version).toBe(1);
    expect(sameCustomerCopy.customerId).toBe(customerA.id);
    expect(sameCustomerCopy.title).toBe("Tilbud til genbrug");
    const sameCustomerDetail = await getQuoteDetail(session, sameCustomerCopy.id);
    expect(sameCustomerDetail.lineItems).toHaveLength(1);
    expect(sameCustomerDetail.lineItems[0].description).toBe("Materialer");

    const differentCustomerCopy = await duplicateQuote(session, source.id, customerSame.id);
    cleanupQuotes.push(differentCustomerCopy.id);
    expect(differentCustomerCopy.customerId).toBe(customerSame.id);
    expect(differentCustomerCopy.version).toBe(1);
    const differentCustomerDetail = await getQuoteDetail(session, differentCustomerCopy.id);
    expect(differentCustomerDetail.lineItems).toHaveLength(1);

    const ownerB = await createOwnerInNewOrg(cleanupOrgs, cleanupUsers, "Org B (quotes.test duplicateQuote)");
    const customerB = await createTestCustomer({ organizationId: ownerB.organizationId });
    cleanupCustomers.push(customerB.id);

    await expect(duplicateQuote(session, source.id, customerB.id)).rejects.toThrow();

    const rows = await db.select().from(quotes).where(eq(quotes.customerId, customerB.id));
    expect(rows).toHaveLength(0);
  });

  it("duplicateQuote carries sectionName and needsPricing forward", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const session = ownerSession(owner);
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);

    const source = await createQuote(session, {
      customerId: customer.id,
      title: "Tilbud med sektion til kopi",
      lineItems: [
        {
          description: "Arbejdsløn",
          quantity: 5,
          costPricePerUnit: 0,
          sellPricePerUnit: 0,
          sectionName: "Arbejdsløn",
          needsPricing: true,
        },
      ],
    });
    cleanupQuotes.push(source.id);

    const copy = await duplicateQuote(session, source.id, customer.id);
    cleanupQuotes.push(copy.id);

    const detail = await getQuoteDetail(session, copy.id);
    expect(detail.lineItems[0].sectionName).toBe("Arbejdsløn");
    expect(detail.lineItems[0].needsPricing).toBe(true);
  });

  describe("sendQuote", () => {
    it("sends a quote: emails the PDF with a link, advances status/token/dates, and logs a communication", async () => {
      const { sendEmailMock, sendQuote: sendQuoteMocked, createQuote: createQuoteMocked } = await importMockedSendQuote({
        ok: true,
        providerMessageId: "msg-1",
      });

      const owner = await createTestUser({ role: "owner" });
      cleanupUsers.push(owner.id);
      const customer = await createTestCustomer({ organizationId: owner.organizationId });
      cleanupCustomers.push(customer.id);
      await db.update(customers).set({ email: "kunde-send@example.com" }).where(eq(customers.id, customer.id));
      const session = ownerSession(owner);
      const quote = await createQuoteMocked(session, {
        customerId: customer.id,
        title: "Tilbud på udestue",
        lineItems: [{ description: "Træ", quantity: 1, costPricePerUnit: 100, sellPricePerUnit: 150 }],
      });
      cleanupQuotes.push(quote.id);

      const before = Date.now();
      const sent = await sendQuoteMocked(session, quote.id);

      expect(sent.status).toBe("sent");
      expect(sent.accessToken).not.toBeNull();
      expect(sent.sentAt).not.toBeNull();
      expect(sent.followUpAt).not.toBeNull();
      const followUpMs = new Date(sent.followUpAt as unknown as string).getTime();
      const expectedFollowUpMs = before + QUOTE_FOLLOW_UP_DELAY_DAYS * 24 * 60 * 60 * 1000;
      expect(Math.abs(followUpMs - expectedFollowUpMs)).toBeLessThan(5000);

      expect(sendEmailMock).toHaveBeenCalledTimes(1);
      const [to, , body] = sendEmailMock.mock.calls[0];
      expect(to).toBe("kunde-send@example.com");
      expect(body).toContain(sent.accessToken);
      // The customer-facing link lives at the public /tilbud-svar/[token]
      // page (not /tilbud/[token], which would collide with the owner's own
      // quote-detail route at the Next.js routing level - see middleware.ts).
      expect(body).toContain(`/tilbud-svar/${sent.accessToken}`);
      expect(body).not.toContain(`/tilbud/${sent.accessToken}`);
      const [organization] = await db.select().from(organizations).where(eq(organizations.id, owner.organizationId));
      expect(body.endsWith(`Med venlig hilsen\n${organization.name}`)).toBe(true);

      const commRows = await db
        .select()
        .from(customerCommunications)
        .where(eq(customerCommunications.customerId, customer.id));
      expect(commRows).toHaveLength(1);
      expect(commRows[0].channel).toBe("email");
      expect(commRows[0].status).toBe("sent");
      expect(commRows[0].providerMessageId).toBe("msg-1-1");
    });

    it("re-sending an already-sent quote regenerates the access token and invalidates the old one", async () => {
      const {
        sendQuote: sendQuoteMocked,
        createQuote: createQuoteMocked,
        getQuoteByToken: getQuoteByTokenMocked,
      } = await importMockedSendQuote({
        ok: true,
        providerMessageId: "msg-1",
      });

      const owner = await createTestUser({ role: "owner" });
      cleanupUsers.push(owner.id);
      const customer = await createTestCustomer({ organizationId: owner.organizationId });
      cleanupCustomers.push(customer.id);
      await db.update(customers).set({ email: "kunde-resend@example.com" }).where(eq(customers.id, customer.id));
      const session = ownerSession(owner);
      const quote = await createQuoteMocked(session, {
        customerId: customer.id,
        title: "Tilbud til gensending",
        lineItems: [{ description: "Træ", quantity: 1, costPricePerUnit: 100, sellPricePerUnit: 150 }],
      });
      cleanupQuotes.push(quote.id);

      const first = await sendQuoteMocked(session, quote.id);
      const firstToken = first.accessToken as string;
      const second = await sendQuoteMocked(session, quote.id);
      const secondToken = second.accessToken as string;

      expect(secondToken).not.toBe(firstToken);
      expect(second.status).toBe("sent");
      expect(second.id).toBe(first.id);

      // Checked directly against the row too: the old token no longer
      // matches any quote, since accessToken is unique and this second
      // send overwrote it.
      const oldTokenRows = await db.select().from(quotes).where(eq(quotes.accessToken, firstToken));
      expect(oldTokenRows).toHaveLength(0);

      // Review Focus item 1 (Task 7 brief): the superseded original token
      // resolves to nothing at all, while the fresh one resolves correctly.
      expect(await getQuoteByTokenMocked(firstToken)).toBeNull();
      const viaSecondToken = await getQuoteByTokenMocked(secondToken);
      expect(viaSecondToken?.id).toBe(quote.id);
    });

    it("refuses to send a quote with no line items, and sends no email", async () => {
      const { sendEmailMock, sendQuote: sendQuoteMocked, createQuote: createQuoteMocked } = await importMockedSendQuote({
        ok: true,
        providerMessageId: "msg-1",
      });

      const owner = await createTestUser({ role: "owner" });
      cleanupUsers.push(owner.id);
      const customer = await createTestCustomer({ organizationId: owner.organizationId });
      cleanupCustomers.push(customer.id);
      await db.update(customers).set({ email: "kunde-no-items@example.com" }).where(eq(customers.id, customer.id));
      const session = ownerSession(owner);
      const quote = await createQuoteMocked(session, { customerId: customer.id, title: "Tomt tilbud", lineItems: [] });
      cleanupQuotes.push(quote.id);

      await expect(sendQuoteMocked(session, quote.id)).rejects.toThrow();
      expect(sendEmailMock).not.toHaveBeenCalled();

      const [row] = await db.select().from(quotes).where(eq(quotes.id, quote.id));
      expect(row.status).toBe("draft");
      expect(row.accessToken).toBeNull();
    });

    it.each(["accepted", "rejected"] as const)(
      "refuses to send a quote that has already been %s, and sends no email, and leaves the row untouched",
      async (status) => {
        const { sendEmailMock, sendQuote: sendQuoteMocked, createQuote: createQuoteMocked } = await importMockedSendQuote({
          ok: true,
          providerMessageId: "msg-1",
        });

        const owner = await createTestUser({ role: "owner" });
        cleanupUsers.push(owner.id);
        const customer = await createTestCustomer({ organizationId: owner.organizationId });
        cleanupCustomers.push(customer.id);
        await db.update(customers).set({ email: `kunde-${status}@example.com` }).where(eq(customers.id, customer.id));
        const session = ownerSession(owner);
        const quote = await createQuoteMocked(session, {
          customerId: customer.id,
          title: "Tilbud allerede besvaret",
          lineItems: [{ description: "Træ", quantity: 1, costPricePerUnit: 100, sellPricePerUnit: 150 }],
        });
        cleanupQuotes.push(quote.id);
        // Set directly rather than through the accept/reject flow - only the
        // resulting status matters here.
        await db.update(quotes).set({ status }).where(eq(quotes.id, quote.id));

        await expect(sendQuoteMocked(session, quote.id)).rejects.toThrow();
        expect(sendEmailMock).not.toHaveBeenCalled();

        const [row] = await db.select().from(quotes).where(eq(quotes.id, quote.id));
        expect(row.status).toBe(status);
        expect(row.accessToken).toBeNull();
      }
    );

    it("refuses to send a quote whose customer has no email, and sends no email", async () => {
      const { sendEmailMock, sendQuote: sendQuoteMocked, createQuote: createQuoteMocked } = await importMockedSendQuote({
        ok: true,
        providerMessageId: "msg-1",
      });

      const owner = await createTestUser({ role: "owner" });
      cleanupUsers.push(owner.id);
      const customer = await createTestCustomer({ organizationId: owner.organizationId });
      cleanupCustomers.push(customer.id);
      const session = ownerSession(owner);
      const quote = await createQuoteMocked(session, {
        customerId: customer.id,
        title: "Tilbud uden e-mail",
        lineItems: [{ description: "Træ", quantity: 1, costPricePerUnit: 100, sellPricePerUnit: 150 }],
      });
      cleanupQuotes.push(quote.id);

      await expect(sendQuoteMocked(session, quote.id)).rejects.toThrow();
      expect(sendEmailMock).not.toHaveBeenCalled();

      const [row] = await db.select().from(quotes).where(eq(quotes.id, quote.id));
      expect(row.status).toBe("draft");
      expect(row.accessToken).toBeNull();
    });

    it("throws for a quote belonging to a different organization than the caller, and sends no email", async () => {
      const { sendEmailMock, sendQuote: sendQuoteMocked, createQuote: createQuoteMocked } = await importMockedSendQuote({
        ok: true,
        providerMessageId: "msg-1",
      });

      const ownerA = await createTestUser({ role: "owner" });
      cleanupUsers.push(ownerA.id);
      const ownerB = await createOwnerInNewOrg(cleanupOrgs, cleanupUsers, "Org B (quotes.test sendQuote)");
      const customerB = await createTestCustomer({ organizationId: ownerB.organizationId });
      cleanupCustomers.push(customerB.id);
      await db.update(customers).set({ email: "kunde-orgb@example.com" }).where(eq(customers.id, customerB.id));
      const quoteB = await createQuoteMocked(ownerSession(ownerB), {
        customerId: customerB.id,
        title: "Org B tilbud",
        lineItems: [{ description: "Træ", quantity: 1, costPricePerUnit: 100, sellPricePerUnit: 150 }],
      });
      cleanupQuotes.push(quoteB.id);

      await expect(sendQuoteMocked(ownerSession(ownerA), quoteB.id)).rejects.toThrow("Quote not found");
      expect(sendEmailMock).not.toHaveBeenCalled();
    });

    it("refuses to act on a superseded quote (sent, but with its token revoked), and sends no email", async () => {
      const { sendEmailMock, createQuote: createQuoteMocked, sendQuote: sendQuoteMocked } = await importMockedSendQuote({
        ok: true,
        providerMessageId: "send-superseded",
      });
      const owner = await createTestUser({ role: "owner" });
      cleanupUsers.push(owner.id);
      const customer = await createTestCustomer({ organizationId: owner.organizationId });
      cleanupCustomers.push(customer.id);
      await db.update(customers).set({ email: "kunde-race@example.com" }).where(eq(customers.id, customer.id));
      const session = ownerSession(owner);
      const quote = await createQuoteMocked(session, {
        customerId: customer.id,
        title: "Tilbud",
        lineItems: [{ description: "Træ", quantity: 1, costPricePerUnit: 100, sellPricePerUnit: 150 }],
      });
      cleanupQuotes.push(quote.id);
      await db.update(quotes).set({ status: "sent", accessToken: null }).where(eq(quotes.id, quote.id));

      await expect(sendQuoteMocked(session, quote.id)).rejects.toThrow("overhalet af en nyere version");
      expect(sendEmailMock).not.toHaveBeenCalled();

      const [row] = await db.select().from(quotes).where(eq(quotes.id, quote.id));
      expect(row.accessToken).toBeNull();
      expect(row.followUpAt).toBeNull();
    });

    it("throws and leaves the customer's answer untouched when the quote is accepted while the email is being sent", async () => {
      const { sendEmailMock, createQuote: createQuoteMocked, sendQuote: sendQuoteMocked } = await importMockedSendQuote({
        ok: true,
        providerMessageId: "send-accepted-midway",
      });
      const owner = await createTestUser({ role: "owner" });
      cleanupUsers.push(owner.id);
      const customer = await createTestCustomer({ organizationId: owner.organizationId });
      cleanupCustomers.push(customer.id);
      await db.update(customers).set({ email: "kunde-race@example.com" }).where(eq(customers.id, customer.id));
      const session = ownerSession(owner);
      const quote = await createQuoteMocked(session, {
        customerId: customer.id,
        title: "Tilbud",
        lineItems: [{ description: "Træ", quantity: 1, costPricePerUnit: 100, sellPricePerUnit: 150 }],
      });
      cleanupQuotes.push(quote.id);
      await markQuoteSent(quote.id, "send-accepted-midway");
      const respondedAt = new Date("2026-12-01T10:00:00Z");
      sendEmailMock.mockImplementationOnce(async () => {
        await db
          .update(quotes)
          .set({ status: "accepted", respondedAt, respondedByName: "Kunden", respondedByIp: "10.0.0.8" })
          .where(eq(quotes.id, quote.id));
        return { ok: true, providerMessageId: `send-accepted-midway-${quote.id}` };
      });

      await expect(sendQuoteMocked(session, quote.id)).rejects.toThrow("Tilbuddet blev ændret, mens det blev sendt");

      const [row] = await db.select().from(quotes).where(eq(quotes.id, quote.id));
      expect(row.status).toBe("accepted");
      expect(row.accessToken).toBe("send-accepted-midway");
      expect(row.followUpAt).toBeNull();
      expect(row.respondedByName).toBe("Kunden");
      expect(row.respondedByIp).toBe("10.0.0.8");
      expect(row.respondedAt).toEqual(respondedAt);
    });

    it("throws and leaves the quote superseded when a new version replaces it while the email is being sent", async () => {
      const { sendEmailMock, createQuote: createQuoteMocked, sendQuote: sendQuoteMocked } = await importMockedSendQuote({
        ok: true,
        providerMessageId: "send-superseded-midway",
      });
      const owner = await createTestUser({ role: "owner" });
      cleanupUsers.push(owner.id);
      const customer = await createTestCustomer({ organizationId: owner.organizationId });
      cleanupCustomers.push(customer.id);
      await db.update(customers).set({ email: "kunde-race@example.com" }).where(eq(customers.id, customer.id));
      const session = ownerSession(owner);
      const quote = await createQuoteMocked(session, {
        customerId: customer.id,
        title: "Tilbud",
        lineItems: [{ description: "Træ", quantity: 1, costPricePerUnit: 100, sellPricePerUnit: 150 }],
      });
      cleanupQuotes.push(quote.id);
      await markQuoteSent(quote.id, "send-superseded-midway");
      sendEmailMock.mockImplementationOnce(async () => {
        const v2 = await createNewVersion(session, quote.id);
        cleanupQuotes.push(v2.id);
        return { ok: true, providerMessageId: `send-superseded-midway-${quote.id}` };
      });

      await expect(sendQuoteMocked(session, quote.id)).rejects.toThrow("Tilbuddet blev ændret, mens det blev sendt");

      // Status is still "sent" here, so only the token tells the two apart.
      const [row] = await db.select().from(quotes).where(eq(quotes.id, quote.id));
      expect(row.accessToken).toBeNull();
      expect(row.followUpAt).toBeNull();
    });

    // Own organization: these sweep by quoteNumber, which another test file
    // could be handing out in the shared default organization right now.
    async function setupVersionedQuote(createQuoteMocked: typeof createQuote, label: string) {
      const owner = await createOwnerInNewOrg(cleanupOrgs, cleanupUsers, `Org (quotes.test ${label})`);
      const customer = await createTestCustomer({ organizationId: owner.organizationId });
      cleanupCustomers.push(customer.id);
      await db.update(customers).set({ email: "kunde-versions@example.com" }).where(eq(customers.id, customer.id));
      const session = ownerSession(owner);
      const v1 = await createQuoteMocked(session, {
        customerId: customer.id,
        title: "Tilbud i flere versioner",
        lineItems: [{ description: "Træ", quantity: 1, costPricePerUnit: 100, sellPricePerUnit: 150 }],
      });
      cleanupQuotes.push(v1.id);
      return { session, v1 };
    }

    it.each(["sent", "rejected"] as const)(
      "sending one of two drafts branched from the same %s version revokes the other's link",
      async (sourceStatus) => {
        const { sendQuote: sendQuoteMocked, createQuote: createQuoteMocked } = await importMockedSendQuote({
          ok: true,
          providerMessageId: `siblings-${sourceStatus}-${Date.now()}`,
        });
        const { session, v1 } = await setupVersionedQuote(createQuoteMocked, `siblings ${sourceStatus}`);

        const sentV1 = await sendQuoteMocked(session, v1.id);
        if (sourceStatus === "rejected") await rejectQuoteByToken(sentV1.accessToken as string, "Kunden", "10.0.0.11");
        // Both branched before either is sent, so createNewVersion has no
        // open sibling to revoke either time.
        const v2 = await createNewVersion(session, v1.id);
        cleanupQuotes.push(v2.id);
        const v3 = await createNewVersion(session, v1.id);
        cleanupQuotes.push(v3.id);

        const sentV2 = await sendQuoteMocked(session, v2.id);
        const sentV3 = await sendQuoteMocked(session, v3.id);

        const [v2Row] = await db.select().from(quotes).where(eq(quotes.id, v2.id));
        expect(v2Row.status).toBe("sent");
        expect(v2Row.accessToken).toBeNull();
        expect(v2Row.followUpAt).toBeNull();
        await expect(acceptQuoteByToken(sentV2.accessToken as string, "Kunden", "10.0.0.11")).rejects.toThrow();
        expect((await getQuoteByToken(sentV3.accessToken as string))?.id).toBe(v3.id);

        // An answered version keeps its token, so its old link still shows the answer.
        const [v1Row] = await db.select().from(quotes).where(eq(quotes.id, v1.id));
        expect(v1Row.accessToken).toBe(sourceStatus === "rejected" ? sentV1.accessToken : null);
      }
    );

    it("a send that loses its own race leaves a sibling version's link alive", async () => {
      const {
        sendEmailMock,
        sendQuote: sendQuoteMocked,
        createQuote: createQuoteMocked,
      } = await importMockedSendQuote({ ok: true, providerMessageId: `siblings-lost-${Date.now()}` });
      const { session, v1 } = await setupVersionedQuote(createQuoteMocked, "siblings lost race");
      await sendQuoteMocked(session, v1.id);
      const v2 = await createNewVersion(session, v1.id);
      cleanupQuotes.push(v2.id);
      const v3 = await createNewVersion(session, v1.id);
      cleanupQuotes.push(v3.id);
      const sentV2 = await sendQuoteMocked(session, v2.id);

      sendEmailMock.mockImplementationOnce(async () => {
        await db.update(quotes).set({ status: "rejected" }).where(eq(quotes.id, v3.id));
        return { ok: true, providerMessageId: `siblings-lost-midway-${v3.id}` };
      });
      await expect(sendQuoteMocked(session, v3.id)).rejects.toThrow("Tilbuddet blev ændret, mens det blev sendt");

      expect((await getQuoteByToken(sentV2.accessToken as string))?.id).toBe(v2.id);
    });

    it("persists the chosen template", async () => {
      const { sendQuote: sendQuoteMocked, createQuote: createQuoteMocked } = await importMockedSendQuote({
        ok: true,
        providerMessageId: "msg-template",
      });

      const owner = await createTestUser({ role: "owner" });
      cleanupUsers.push(owner.id);
      const customer = await createTestCustomer({ organizationId: owner.organizationId });
      cleanupCustomers.push(customer.id);
      await db.update(customers).set({ email: "kunde-template@example.com" }).where(eq(customers.id, customer.id));
      const session = ownerSession(owner);
      const quote = await createQuoteMocked(session, {
        customerId: customer.id,
        title: "Tilbud med skabelon",
        lineItems: [{ description: "Træ", quantity: 1, costPricePerUnit: 100, sellPricePerUnit: 150 }],
      });
      cleanupQuotes.push(quote.id);

      const sent = await sendQuoteMocked(session, quote.id, "minimal");
      expect(sent.template).toBe("minimal");
    });

    it("keeps the quote's existing default template when no template argument is given", async () => {
      const { sendQuote: sendQuoteMocked, createQuote: createQuoteMocked } = await importMockedSendQuote({
        ok: true,
        providerMessageId: "msg-template-default",
      });

      const owner = await createTestUser({ role: "owner" });
      cleanupUsers.push(owner.id);
      const customer = await createTestCustomer({ organizationId: owner.organizationId });
      cleanupCustomers.push(customer.id);
      await db.update(customers).set({ email: "kunde-template-default@example.com" }).where(eq(customers.id, customer.id));
      const session = ownerSession(owner);
      const quote = await createQuoteMocked(session, {
        customerId: customer.id,
        title: "Tilbud uden valgt skabelon",
        lineItems: [{ description: "Træ", quantity: 1, costPricePerUnit: 100, sellPricePerUnit: 150 }],
      });
      cleanupQuotes.push(quote.id);

      const sent = await sendQuoteMocked(session, quote.id);
      expect(sent.template).toBe("standard");
    });
  });

  describe("getOverdueQuoteFollowUps", () => {
    it("returns a sent quote whose followUpAt is in the past, excludes one whose followUpAt is in the future, and excludes an accepted one despite a stale followUpAt", async () => {
      const owner = await createTestUser({ role: "owner" });
      cleanupUsers.push(owner.id);
      const customer = await createTestCustomer({ organizationId: owner.organizationId });
      cleanupCustomers.push(customer.id);
      const session = ownerSession(owner);

      const past = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const future = new Date(Date.now() + 24 * 60 * 60 * 1000);

      const overdue = await createQuote(session, { customerId: customer.id, title: "Overdue", lineItems: [] });
      cleanupQuotes.push(overdue.id);
      await db.update(quotes).set({ status: "sent", followUpAt: past }).where(eq(quotes.id, overdue.id));

      const notYetDue = await createQuote(session, { customerId: customer.id, title: "Not yet due", lineItems: [] });
      cleanupQuotes.push(notYetDue.id);
      await db.update(quotes).set({ status: "sent", followUpAt: future }).where(eq(quotes.id, notYetDue.id));

      const accepted = await createQuote(session, { customerId: customer.id, title: "Accepted", lineItems: [] });
      cleanupQuotes.push(accepted.id);
      await db.update(quotes).set({ status: "accepted", followUpAt: past }).where(eq(quotes.id, accepted.id));

      const result = await getOverdueQuoteFollowUps(session);
      const resultIds = result.map((q) => q.id);

      expect(resultIds).toContain(overdue.id);
      expect(resultIds).not.toContain(notYetDue.id);
      expect(resultIds).not.toContain(accepted.id);
    });
  });

  describe("sendQuoteFollowUp", () => {
    it("sends a reminder email reusing the existing access token, logs a communication, and reschedules followUpAt later", async () => {
      const { sendEmailMock, createQuote: createQuoteMocked, sendQuoteFollowUp: sendQuoteFollowUpMocked } =
        await importMockedSendQuote({ ok: true, providerMessageId: "followup-msg" });

      const owner = await createTestUser({ role: "owner" });
      cleanupUsers.push(owner.id);
      const customer = await createTestCustomer({ organizationId: owner.organizationId });
      cleanupCustomers.push(customer.id);
      await db.update(customers).set({ email: "kunde-followup@example.com" }).where(eq(customers.id, customer.id));
      const session = ownerSession(owner);
      const quote = await createQuoteMocked(session, {
        customerId: customer.id,
        title: "Tilbud til påmindelse",
        lineItems: [{ description: "Træ", quantity: 1, costPricePerUnit: 100, sellPricePerUnit: 150 }],
      });
      cleanupQuotes.push(quote.id);

      const originalFollowUpAt = new Date(Date.now() - 24 * 60 * 60 * 1000);
      await db
        .update(quotes)
        .set({ status: "sent", accessToken: "followup-test-token", followUpAt: originalFollowUpAt })
        .where(eq(quotes.id, quote.id));

      const before = Date.now();
      const result = await sendQuoteFollowUpMocked(session, quote.id);

      expect(sendEmailMock).toHaveBeenCalledTimes(1);
      const [to, , followUpBody] = sendEmailMock.mock.calls[0];
      expect(to).toBe("kunde-followup@example.com");

      // Not a re-send: the original link/token stays valid, so the reminder
      // reuses it rather than generating a fresh one.
      expect(result.accessToken).toBe("followup-test-token");
      // Same corrected public-page path as sendQuote's own link - see that
      // test's comment above.
      expect(followUpBody).toContain(`/tilbud-svar/${result.accessToken}`);
      expect(followUpBody).not.toContain(`/tilbud/${result.accessToken}`);
      const [organization] = await db.select().from(organizations).where(eq(organizations.id, owner.organizationId));
      expect(followUpBody.endsWith(`Med venlig hilsen\n${organization.name}`)).toBe(true);

      const commRows = await db
        .select()
        .from(customerCommunications)
        .where(eq(customerCommunications.customerId, customer.id));
      expect(commRows).toHaveLength(1);
      expect(commRows[0].channel).toBe("email");
      expect(commRows[0].status).toBe("sent");
      expect(commRows[0].providerMessageId).toBe("followup-msg-1");

      const newFollowUpMs = new Date(result.followUpAt as unknown as string).getTime();
      expect(newFollowUpMs).toBeGreaterThan(originalFollowUpAt.getTime());
      const expectedFollowUpMs = before + QUOTE_FOLLOW_UP_DELAY_DAYS * 24 * 60 * 60 * 1000;
      expect(Math.abs(newFollowUpMs - expectedFollowUpMs)).toBeLessThan(5000);
    });

    it("throws for a quote that isn't \"sent\", and sends no email", async () => {
      const { sendEmailMock, createQuote: createQuoteMocked, sendQuoteFollowUp: sendQuoteFollowUpMocked } =
        await importMockedSendQuote({ ok: true, providerMessageId: "followup-msg" });

      const owner = await createTestUser({ role: "owner" });
      cleanupUsers.push(owner.id);
      const customer = await createTestCustomer({ organizationId: owner.organizationId });
      cleanupCustomers.push(customer.id);
      // Set so a rejection here can only be the status guard, not the
      // unrelated "no email" check sendQuoteFollowUp also makes.
      await db.update(customers).set({ email: "kunde-draft@example.com" }).where(eq(customers.id, customer.id));
      const session = ownerSession(owner);
      const quote = await createQuoteMocked(session, {
        customerId: customer.id,
        title: "Tilbud stadig kladde",
        lineItems: [{ description: "Træ", quantity: 1, costPricePerUnit: 100, sellPricePerUnit: 150 }],
      });
      cleanupQuotes.push(quote.id);

      await expect(sendQuoteFollowUpMocked(session, quote.id)).rejects.toThrow();
      expect(sendEmailMock).not.toHaveBeenCalled();
    });

    it("refuses to act on a superseded quote (sent, but with its token revoked), and sends no email", async () => {
      const { sendEmailMock, createQuote: createQuoteMocked, sendQuoteFollowUp: sendQuoteFollowUpMocked } = await importMockedSendQuote({
        ok: true,
        providerMessageId: "followup-superseded",
      });
      const owner = await createTestUser({ role: "owner" });
      cleanupUsers.push(owner.id);
      const customer = await createTestCustomer({ organizationId: owner.organizationId });
      cleanupCustomers.push(customer.id);
      await db.update(customers).set({ email: "kunde-race@example.com" }).where(eq(customers.id, customer.id));
      const session = ownerSession(owner);
      const quote = await createQuoteMocked(session, {
        customerId: customer.id,
        title: "Tilbud",
        lineItems: [{ description: "Træ", quantity: 1, costPricePerUnit: 100, sellPricePerUnit: 150 }],
      });
      cleanupQuotes.push(quote.id);
      await db.update(quotes).set({ status: "sent", accessToken: null }).where(eq(quotes.id, quote.id));

      await expect(sendQuoteFollowUpMocked(session, quote.id)).rejects.toThrow("overhalet af en nyere version");
      expect(sendEmailMock).not.toHaveBeenCalled();

      const [row] = await db.select().from(quotes).where(eq(quotes.id, quote.id));
      expect(row.accessToken).toBeNull();
      expect(row.followUpAt).toBeNull();
    });

    it("throws and leaves the customer's answer untouched when the quote is accepted while the email is being sent", async () => {
      const { sendEmailMock, createQuote: createQuoteMocked, sendQuoteFollowUp: sendQuoteFollowUpMocked } = await importMockedSendQuote({
        ok: true,
        providerMessageId: "followup-accepted-midway",
      });
      const owner = await createTestUser({ role: "owner" });
      cleanupUsers.push(owner.id);
      const customer = await createTestCustomer({ organizationId: owner.organizationId });
      cleanupCustomers.push(customer.id);
      await db.update(customers).set({ email: "kunde-race@example.com" }).where(eq(customers.id, customer.id));
      const session = ownerSession(owner);
      const quote = await createQuoteMocked(session, {
        customerId: customer.id,
        title: "Tilbud",
        lineItems: [{ description: "Træ", quantity: 1, costPricePerUnit: 100, sellPricePerUnit: 150 }],
      });
      cleanupQuotes.push(quote.id);
      await markQuoteSent(quote.id, "followup-accepted-midway");
      const respondedAt = new Date("2026-12-01T10:00:00Z");
      sendEmailMock.mockImplementationOnce(async () => {
        await db
          .update(quotes)
          .set({ status: "accepted", respondedAt, respondedByName: "Kunden", respondedByIp: "10.0.0.8" })
          .where(eq(quotes.id, quote.id));
        return { ok: true, providerMessageId: `followup-accepted-midway-${quote.id}` };
      });

      await expect(sendQuoteFollowUpMocked(session, quote.id)).rejects.toThrow("Tilbuddet blev ændret, mens det blev sendt");

      const [row] = await db.select().from(quotes).where(eq(quotes.id, quote.id));
      expect(row.status).toBe("accepted");
      expect(row.accessToken).toBe("followup-accepted-midway");
      expect(row.followUpAt).toBeNull();
      expect(row.respondedByName).toBe("Kunden");
      expect(row.respondedByIp).toBe("10.0.0.8");
      expect(row.respondedAt).toEqual(respondedAt);
    });

    it("throws and leaves the quote superseded when a new version replaces it while the email is being sent", async () => {
      const { sendEmailMock, createQuote: createQuoteMocked, sendQuoteFollowUp: sendQuoteFollowUpMocked } = await importMockedSendQuote({
        ok: true,
        providerMessageId: "followup-superseded-midway",
      });
      const owner = await createTestUser({ role: "owner" });
      cleanupUsers.push(owner.id);
      const customer = await createTestCustomer({ organizationId: owner.organizationId });
      cleanupCustomers.push(customer.id);
      await db.update(customers).set({ email: "kunde-race@example.com" }).where(eq(customers.id, customer.id));
      const session = ownerSession(owner);
      const quote = await createQuoteMocked(session, {
        customerId: customer.id,
        title: "Tilbud",
        lineItems: [{ description: "Træ", quantity: 1, costPricePerUnit: 100, sellPricePerUnit: 150 }],
      });
      cleanupQuotes.push(quote.id);
      await markQuoteSent(quote.id, "followup-superseded-midway");
      sendEmailMock.mockImplementationOnce(async () => {
        const v2 = await createNewVersion(session, quote.id);
        cleanupQuotes.push(v2.id);
        return { ok: true, providerMessageId: `followup-superseded-midway-${quote.id}` };
      });

      await expect(sendQuoteFollowUpMocked(session, quote.id)).rejects.toThrow("Tilbuddet blev ændret, mens det blev sendt");

      // Status is still "sent" here, so only the token tells the two apart.
      const [row] = await db.select().from(quotes).where(eq(quotes.id, quote.id));
      expect(row.accessToken).toBeNull();
      expect(row.followUpAt).toBeNull();
    });
  });

  describe("public token-based access (getQuoteByToken / acceptQuoteByToken / rejectQuoteByToken)", () => {
    it("getQuoteByToken resolves a sent quote's line items and customer name/address, and returns null for an unknown token", async () => {
      const owner = await createTestUser({ role: "owner" });
      cleanupUsers.push(owner.id);
      const customer = await createTestCustomer({ organizationId: owner.organizationId });
      cleanupCustomers.push(customer.id);
      const session = ownerSession(owner);
      const address = await createCustomerAddress(session, customer.id, { address: "Testvej 1" });

      const quote = await createQuote(session, {
        customerId: customer.id,
        customerAddressId: address.id,
        title: "Tilbud på carport",
        lineItems: [
          { description: "Træ", quantity: 10, costPricePerUnit: 50, sellPricePerUnit: 80 },
          { description: "Arbejdsløn", quantity: 4, unit: "timer", costPricePerUnit: 300, sellPricePerUnit: 450 },
        ],
      });
      cleanupQuotes.push(quote.id);
      await markQuoteSent(quote.id, "tok-happy-path");

      const resolved = await getQuoteByToken("tok-happy-path");
      expect(resolved?.id).toBe(quote.id);
      expect(resolved?.lineItems).toHaveLength(2);
      expect(resolved?.customerName).toBe(customer.name);
      expect(resolved?.customerAddress).toBe("Testvej 1");

      expect(await getQuoteByToken("does-not-exist")).toBeNull();
    });

    it("recordQuoteView increments viewCount and sets lastViewedAt", async () => {
      const owner = await createTestUser({ role: "owner" });
      cleanupUsers.push(owner.id);
      const customer = await createTestCustomer({ organizationId: owner.organizationId });
      cleanupCustomers.push(customer.id);
      const session = ownerSession(owner);

      const quote = await createQuote(session, {
        customerId: customer.id,
        title: "Tilbud med visninger",
        lineItems: [{ description: "Materialer", quantity: 1, costPricePerUnit: 10, sellPricePerUnit: 15 }],
      });
      cleanupQuotes.push(quote.id);
      await markQuoteSent(quote.id, "tok-view-count");

      await recordQuoteView("tok-view-count");
      await recordQuoteView("tok-view-count");

      const detail = await getQuoteDetail(session, quote.id);
      expect(detail.viewCount).toBe(2);
      expect(detail.lastViewedAt).not.toBeNull();
    });

    it("recordQuoteView on an unknown token is a no-op, not a throw", async () => {
      await expect(recordQuoteView("not-a-real-token")).resolves.toBeUndefined();
    });

    it("getQuoteDetail (the owner page's own data call) never increments viewCount", async () => {
      const owner = await createTestUser({ role: "owner" });
      cleanupUsers.push(owner.id);
      const customer = await createTestCustomer({ organizationId: owner.organizationId });
      cleanupCustomers.push(customer.id);
      const session = ownerSession(owner);

      const quote = await createQuote(session, {
        customerId: customer.id,
        title: "Tilbud uden visninger",
        lineItems: [{ description: "Materialer", quantity: 1, costPricePerUnit: 10, sellPricePerUnit: 15 }],
      });
      cleanupQuotes.push(quote.id);
      await markQuoteSent(quote.id, "tok-no-owner-view");

      await getQuoteDetail(session, quote.id);
      await getQuoteDetail(session, quote.id);
      const detail = await getQuoteDetail(session, quote.id);
      expect(detail.viewCount).toBe(0);
    });

    it("Review Focus 2: is scoped strictly to the exact accessToken row, even when two organizations' quotes share a quoteNumber", async () => {
      const year = copenhagenDateString(new Date()).slice(0, 4);
      const ownerA = await createOwnerInNewOrg(cleanupOrgs, cleanupUsers, "Org A (quotes.test getQuoteByToken collision)");
      const customerA = await createTestCustomer({ organizationId: ownerA.organizationId });
      cleanupCustomers.push(customerA.id);
      const [quoteA] = await db
        .insert(quotes)
        .values({
          organizationId: ownerA.organizationId,
          customerId: customerA.id,
          quoteNumber: `${year}-0001`,
          title: "Org A tilbud",
          status: "sent",
          accessToken: "tok-org-a",
        })
        .returning();
      cleanupQuotes.push(quoteA.id);

      const ownerB = await createOwnerInNewOrg(cleanupOrgs, cleanupUsers, "Org B (quotes.test getQuoteByToken collision)");
      const customerB = await createTestCustomer({ organizationId: ownerB.organizationId });
      cleanupCustomers.push(customerB.id);
      const [quoteB] = await db
        .insert(quotes)
        .values({
          organizationId: ownerB.organizationId,
          customerId: customerB.id,
          quoteNumber: `${year}-0001`,
          title: "Org B tilbud",
          status: "sent",
          accessToken: "tok-org-b",
        })
        .returning();
      cleanupQuotes.push(quoteB.id);

      const resolvedA = await getQuoteByToken("tok-org-a");
      expect(resolvedA?.id).toBe(quoteA.id);
      expect(resolvedA?.customerName).toBe(customerA.name);
      expect(resolvedA?.organizationName).toBe("Org A (quotes.test getQuoteByToken collision)");

      const resolvedB = await getQuoteByToken("tok-org-b");
      expect(resolvedB?.id).toBe(quoteB.id);
      expect(resolvedB?.customerName).toBe(customerB.name);
      expect(resolvedB?.organizationName).toBe("Org B (quotes.test getQuoteByToken collision)");
    });

    it("acceptQuoteByToken creates a project from a sent quote's title/address/customer and marks the quote accepted", async () => {
      const owner = await createTestUser({ role: "owner" });
      cleanupUsers.push(owner.id);
      const customer = await createTestCustomer({ organizationId: owner.organizationId });
      cleanupCustomers.push(customer.id);
      const session = ownerSession(owner);
      const address = await createCustomerAddress(session, customer.id, { address: "Accepttestvej 7" });

      const quote = await createQuote(session, {
        customerId: customer.id,
        customerAddressId: address.id,
        title: "Tilbud på tilbygning",
        lineItems: [{ description: "Træ", quantity: 1, costPricePerUnit: 100, sellPricePerUnit: 150 }],
      });
      cleanupQuotes.push(quote.id);
      await markQuoteSent(quote.id, "tok-accept-happy");

      const { quote: acceptedQuote, project } = await acceptQuoteByToken("tok-accept-happy", "Hans Hansen", "10.0.0.1");
      cleanupProjects.push(project.id);

      expect(acceptedQuote.status).toBe("accepted");
      expect(acceptedQuote.respondedAt).not.toBeNull();
      expect(acceptedQuote.respondedByName).toBe("Hans Hansen");
      expect(acceptedQuote.respondedByIp).toBe("10.0.0.1");
      expect(acceptedQuote.projectId).toBe(project.id);

      const [createdProject] = await db.select().from(projects).where(eq(projects.id, project.id));
      expect(createdProject.name).toBe("Tilbud på tilbygning");
      expect(createdProject.address).toBe("Accepttestvej 7");
      expect(createdProject.customerId).toBe(customer.id);
      expect(createdProject.customerAddressId).toBe(address.id);
    });

    it("I6: acceptQuoteByToken fires a quote.accepted webhook whose delivered payload never leaks accessToken/respondedByIp", async () => {
      const owner = await createOwnerInNewOrg(cleanupOrgs, cleanupUsers, "Org (quotes.test I6 webhook)");
      const customer = await createTestCustomer({ organizationId: owner.organizationId });
      cleanupCustomers.push(customer.id);
      const session = ownerSession(owner);

      const { subscription } = await createWebhookSubscription(session, {
        url: "https://example.com/i6-webhook",
        eventTypes: ["quote.accepted"],
      });
      cleanupSubscriptions.push(subscription.id);

      const quote = await createQuote(session, {
        customerId: customer.id,
        title: "Tilbud til webhook-test",
        lineItems: [{ description: "Træ", quantity: 1, costPricePerUnit: 100, sellPricePerUnit: 150 }],
      });
      cleanupQuotes.push(quote.id);
      await markQuoteSent(quote.id, "tok-i6-webhook");

      webhookFetchMock.mockResolvedValue({ ok: true, status: 200 });
      vi.stubGlobal("fetch", webhookFetchStub);

      const { project } = await acceptQuoteByToken("tok-i6-webhook", "Hans Hansen", "10.0.0.42");
      cleanupProjects.push(project.id);

      // scheduleWebhookEvent's fallback path (after() throws outside a
      // request scope in this test environment - see lib/data/webhooks.ts)
      // fires emitWebhookEvent without awaiting it, so the delivery lands
      // asynchronously after acceptQuoteByToken itself has already returned.
      await vi.waitFor(() => expect(webhookFetchMock).toHaveBeenCalled(), { timeout: 5000 });

      const [, init] = webhookFetchMock.mock.calls[0];
      const body = JSON.parse(init.body as string);
      expect(body.event).toBe("quote.accepted");
      expect(body.data).not.toHaveProperty("accessToken");
      expect(body.data).not.toHaveProperty("respondedByIp");
      expect(body.data.id).toBe(quote.id);
      expect(body.data.quoteNumber).toBe(quote.quoteNumber);
      expect(body.data.status).toBe("accepted");
      expect(body.data.projectId).toBe(project.id);
      expect(body.data.respondedByName).toBe("Hans Hansen");
    });

    it("a project created by accepting a quote can still be deleted, which unlinks the quote", async () => {
      const owner = await createTestUser({ role: "owner" });
      cleanupUsers.push(owner.id);
      const customer = await createTestCustomer({ organizationId: owner.organizationId });
      cleanupCustomers.push(customer.id);
      const session = ownerSession(owner);

      const quote = await createQuote(session, {
        customerId: customer.id,
        title: "Tilbud hvis projekt slettes",
        lineItems: [{ description: "Træ", quantity: 1, costPricePerUnit: 100, sellPricePerUnit: 150 }],
      });
      cleanupQuotes.push(quote.id);
      await markQuoteSent(quote.id, "tok-accept-then-delete");
      const { project } = await acceptQuoteByToken("tok-accept-then-delete", "Hans", "10.0.0.10");
      cleanupProjects.push(project.id);

      await deleteProject(session, project.id);

      expect(await db.select().from(projects).where(eq(projects.id, project.id))).toHaveLength(0);
      const [row] = await db.select().from(quotes).where(eq(quotes.id, quote.id));
      expect(row.projectId).toBeNull();
      expect(row.status).toBe("accepted");
    });

    it("acceptQuoteByToken falls back to a placeholder address when the quote has no customerAddressId", async () => {
      const owner = await createTestUser({ role: "owner" });
      cleanupUsers.push(owner.id);
      const customer = await createTestCustomer({ organizationId: owner.organizationId });
      cleanupCustomers.push(customer.id);
      const session = ownerSession(owner);

      const quote = await createQuote(session, {
        customerId: customer.id,
        title: "Tilbud uden adresse",
        lineItems: [{ description: "Træ", quantity: 1, costPricePerUnit: 100, sellPricePerUnit: 150 }],
      });
      cleanupQuotes.push(quote.id);
      await markQuoteSent(quote.id, "tok-accept-no-address");

      const { project } = await acceptQuoteByToken("tok-accept-no-address", "Ukendt Kunde", "10.0.0.2");
      cleanupProjects.push(project.id);

      const [createdProject] = await db.select().from(projects).where(eq(projects.id, project.id));
      expect(createdProject.address).toBeTruthy();
      expect(createdProject.customerId).toBe(customer.id);
    });

    it("Review Focus 3: a second acceptQuoteByToken call on an already-accepted quote throws and creates no second project", async () => {
      const owner = await createTestUser({ role: "owner" });
      cleanupUsers.push(owner.id);
      const customer = await createTestCustomer({ organizationId: owner.organizationId });
      cleanupCustomers.push(customer.id);
      const session = ownerSession(owner);

      const quote = await createQuote(session, {
        customerId: customer.id,
        title: "Tilbud til dobbelt-accept-tjek",
        lineItems: [{ description: "Træ", quantity: 1, costPricePerUnit: 100, sellPricePerUnit: 150 }],
      });
      cleanupQuotes.push(quote.id);
      await markQuoteSent(quote.id, "tok-double-accept");

      const { project } = await acceptQuoteByToken("tok-double-accept", "Første", "10.0.0.3");
      cleanupProjects.push(project.id);

      await expect(acceptQuoteByToken("tok-double-accept", "Anden", "10.0.0.4")).rejects.toThrow();

      const projectRows = await db.select().from(projects).where(eq(projects.customerId, customer.id));
      expect(projectRows).toHaveLength(1);
      expect(projectRows[0].id).toBe(project.id);
    });

    it("rejectQuoteByToken sets status rejected with the given reason, and a second response (accept or reject) throws", async () => {
      const owner = await createTestUser({ role: "owner" });
      cleanupUsers.push(owner.id);
      const customer = await createTestCustomer({ organizationId: owner.organizationId });
      cleanupCustomers.push(customer.id);
      const session = ownerSession(owner);

      const quote = await createQuote(session, {
        customerId: customer.id,
        title: "Tilbud til afvisning",
        lineItems: [{ description: "Træ", quantity: 1, costPricePerUnit: 100, sellPricePerUnit: 150 }],
      });
      cleanupQuotes.push(quote.id);
      await markQuoteSent(quote.id, "tok-reject");

      const rejected = await rejectQuoteByToken("tok-reject", "Kirsten Kirstensen", "10.0.0.5", "For dyrt");

      expect(rejected.status).toBe("rejected");
      expect(rejected.rejectionReason).toBe("For dyrt");
      expect(rejected.respondedByName).toBe("Kirsten Kirstensen");
      expect(rejected.respondedByIp).toBe("10.0.0.5");
      expect(rejected.respondedAt).not.toBeNull();

      await expect(acceptQuoteByToken("tok-reject", "Nogen", "10.0.0.6")).rejects.toThrow();
      await expect(rejectQuoteByToken("tok-reject", "Nogen", "10.0.0.6")).rejects.toThrow();

      const projectRows = await db.select().from(projects).where(eq(projects.customerId, customer.id));
      expect(projectRows).toHaveLength(0);
    });

    it("design decision: getQuoteByToken still resolves a token after the quote has been accepted, read-only", async () => {
      const owner = await createTestUser({ role: "owner" });
      cleanupUsers.push(owner.id);
      const customer = await createTestCustomer({ organizationId: owner.organizationId });
      cleanupCustomers.push(customer.id);
      const session = ownerSession(owner);

      const quote = await createQuote(session, {
        customerId: customer.id,
        title: "Tilbud til allerede-besvaret-tjek",
        lineItems: [{ description: "Træ", quantity: 1, costPricePerUnit: 100, sellPricePerUnit: 150 }],
      });
      cleanupQuotes.push(quote.id);
      await markQuoteSent(quote.id, "tok-already-accepted");

      const { project } = await acceptQuoteByToken("tok-already-accepted", "Peter", "10.0.0.7");
      cleanupProjects.push(project.id);

      const resolved = await getQuoteByToken("tok-already-accepted");
      expect(resolved).not.toBeNull();
      expect(resolved?.status).toBe("accepted");
    });

    it("Review Focus 1 (public access variant): after sendQuote re-sends, the original token's getQuoteByToken returns null while the new token resolves", async () => {
      const {
        sendQuote: sendQuoteMocked,
        createQuote: createQuoteMocked,
        getQuoteByToken: getQuoteByTokenMocked,
      } = await importMockedSendQuote({ ok: true, providerMessageId: "msg-supersede" });

      const owner = await createTestUser({ role: "owner" });
      cleanupUsers.push(owner.id);
      const customer = await createTestCustomer({ organizationId: owner.organizationId });
      cleanupCustomers.push(customer.id);
      await db.update(customers).set({ email: "kunde-supersede@example.com" }).where(eq(customers.id, customer.id));
      const session = ownerSession(owner);
      const quote = await createQuoteMocked(session, {
        customerId: customer.id,
        title: "Tilbud til gensendings-token-tjek",
        lineItems: [{ description: "Træ", quantity: 1, costPricePerUnit: 100, sellPricePerUnit: 150 }],
      });
      cleanupQuotes.push(quote.id);

      const first = await sendQuoteMocked(session, quote.id);
      const second = await sendQuoteMocked(session, quote.id);

      expect(await getQuoteByTokenMocked(first.accessToken as string)).toBeNull();
      const viaNewToken = await getQuoteByTokenMocked(second.accessToken as string);
      expect(viaNewToken?.id).toBe(quote.id);
    });
  });
});
