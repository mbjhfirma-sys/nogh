import { describe, it, expect, afterEach, vi } from "vitest";
import { db } from "@/db";
import { invoices, invoiceLineItems, quotes, quoteLineItems, projects, timeEntries, materialRequests, supplierCatalogItems, purchaseOrders, purchaseOrderLineItems, organizations, customers, customerContacts, customerCommunications, userCostRates } from "@/db/schema";
import { eq } from "drizzle-orm";
import { createTestUser, createTestProject, createTestCustomer, deleteTestUser, deleteTestProject, deleteTestCustomer, deleteTestWebhookSubscription } from "@/db/test-helpers";
import { listInvoices, getInvoice, markInvoicePaid, voidInvoice, generateInvoiceFromQuote, generateInvoiceFromProject, getInvoicesNeedingReminder } from "./invoices";
import { updateBillingRates } from "./settings";
import { createSupplier, deleteSupplier } from "./suppliers";
import { createWebhookSubscription } from "./webhooks";
import { copenhagenDateTimeToUTC, copenhagenDateString } from "@/lib/time";
import { addDays } from "@/lib/calendar-week";
import type { AppSession } from "./session";

const cleanupUsers: number[] = [];
const cleanupProjects: number[] = [];
const cleanupCustomers: number[] = [];
const cleanupInvoices: number[] = [];
const cleanupQuotes: number[] = [];
const cleanupSuppliers: { session: AppSession; id: number }[] = [];
const cleanupCatalogItems: number[] = [];
const cleanupMaterialRequests: number[] = [];
const cleanupPurchaseOrders: number[] = [];
const cleanupOrgs: number[] = [];
const cleanupSubscriptions: number[] = [];

// Same reasoning as lib/data/webhooks.test.ts/lib/data/quotes.test.ts: the
// Neon HTTP driver issues every DB query via fetch() too, so markInvoicePaid's
// own DB work (and the webhook delivery it now triggers) must bypass this
// mock for anything bound for Neon's API.
const realFetch = globalThis.fetch;
const webhookFetchMock = vi.fn();
function webhookFetchStub(url: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) {
  if (typeof url === "string" && url.includes("neon.tech")) {
    return realFetch(url, init);
  }
  return webhookFetchMock(url, init);
}

afterEach(async () => {
  vi.unstubAllGlobals();
  webhookFetchMock.mockReset();
  for (const id of cleanupInvoices.splice(0)) {
    await db.delete(invoiceLineItems).where(eq(invoiceLineItems.invoiceId, id));
    await db.delete(invoices).where(eq(invoices.id, id));
  }
  for (const id of cleanupQuotes.splice(0)) {
    await db.delete(quoteLineItems).where(eq(quoteLineItems.quoteId, id));
    await db.delete(quotes).where(eq(quotes.id, id));
  }
  for (const id of cleanupMaterialRequests.splice(0)) await db.delete(materialRequests).where(eq(materialRequests.id, id));
  // Deleted before cleanupSuppliers below: purchaseOrders.supplierId has no
  // onDelete action, so deleteSupplier rejects a supplier that still has a
  // purchase order (see lib/data/suppliers.ts). Cascades to its line items.
  for (const id of cleanupPurchaseOrders.splice(0)) await db.delete(purchaseOrders).where(eq(purchaseOrders.id, id));
  for (const id of cleanupCatalogItems.splice(0)) await db.delete(supplierCatalogItems).where(eq(supplierCatalogItems.id, id));
  for (const { session, id } of cleanupSuppliers.splice(0)) await deleteSupplier(session, id);
  for (const id of cleanupUsers) await db.delete(userCostRates).where(eq(userCostRates.userId, id));
  for (const id of cleanupUsers) await db.delete(timeEntries).where(eq(timeEntries.userId, id));
  for (const id of cleanupProjects.splice(0)) await deleteTestProject(id);
  for (const id of cleanupSubscriptions.splice(0)) await deleteTestWebhookSubscription(id);
  // sendInvoice logs a customerCommunications row (same as sendQuote) -
  // clear it before the customer/user it references can be deleted below.
  for (const id of cleanupCustomers) await db.delete(customerCommunications).where(eq(customerCommunications.customerId, id));
  for (const id of cleanupCustomers.splice(0)) await deleteTestCustomer(id);
  for (const id of cleanupUsers.splice(0)) await deleteTestUser(id);
  // Last: organizations.defaultHourlyBillingRate/defaultMaterialMarkupPercent
  // are mutated directly by this describe block's tests, so each one gets
  // its own disposable organization instead of the shared default one other
  // describe blocks in this file reuse - same reasoning as
  // lib/data/settings.test.ts's own createOrg convention.
  for (const id of cleanupOrgs.splice(0)) await db.delete(organizations).where(eq(organizations.id, id));
});

async function insertTestQuote(overrides: {
  organizationId: number;
  customerId: number;
  projectId?: number;
  status?: "draft" | "sent" | "accepted" | "rejected";
}) {
  const suffix = Math.random().toString(36).slice(2, 10);
  const [quote] = await db
    .insert(quotes)
    .values({
      organizationId: overrides.organizationId,
      customerId: overrides.customerId,
      projectId: overrides.projectId,
      quoteNumber: `2026-${suffix}`,
      title: "Test Quote",
      status: overrides.status ?? "accepted",
    })
    .returning();
  return quote;
}

function ownerSession(user: { id: number; organizationId: number }): AppSession {
  return { user: { id: user.id, role: "owner", organizationId: user.organizationId } };
}
function carpenterSession(user: { id: number; organizationId: number }): AppSession {
  return { user: { id: user.id, role: "carpenter", organizationId: user.organizationId } };
}

async function setup() {
  const owner = await createTestUser({ role: "owner" });
  cleanupUsers.push(owner.id);
  const customer = await createTestCustomer({ organizationId: owner.organizationId });
  cleanupCustomers.push(customer.id);
  return { owner, customer };
}

async function insertTestInvoice(overrides: {
  organizationId: number;
  customerId: number;
  invoiceNumber?: string;
  status?: "draft" | "sent" | "paid" | "overdue" | "void";
  issuedAt?: string;
  dueAt?: string;
  accessToken?: string;
  lastReminderAt?: Date | null;
  reminderCount?: number;
}) {
  const [invoice] = await db
    .insert(invoices)
    .values({
      organizationId: overrides.organizationId,
      customerId: overrides.customerId,
      invoiceNumber: overrides.invoiceNumber ?? `F-2026-${Math.floor(Math.random() * 100000)}`,
      status: overrides.status ?? "draft",
      issuedAt: overrides.issuedAt,
      dueAt: overrides.dueAt,
      accessToken: overrides.accessToken,
      lastReminderAt: overrides.lastReminderAt,
      reminderCount: overrides.reminderCount,
    })
    .returning();
  return invoice;
}

describe("listInvoices", () => {
  it("lists invoices filtered by status, newest first", async () => {
    const { owner, customer } = await setup();
    const first = await insertTestInvoice({ organizationId: owner.organizationId, customerId: customer.id, status: "draft" });
    cleanupInvoices.push(first.id);
    const second = await insertTestInvoice({ organizationId: owner.organizationId, customerId: customer.id, status: "sent" });
    cleanupInvoices.push(second.id);

    const sentOnly = await listInvoices(ownerSession(owner), { status: "sent" });
    expect(sentOnly.map((i) => i.id)).toEqual([second.id]);

    const all = await listInvoices(ownerSession(owner));
    expect(all[0].id).toBe(second.id);
    expect(all.map((i) => i.id)).toContain(first.id);
  });

  it("rejects a non-owner session", async () => {
    const { owner } = await setup();
    await expect(listInvoices(carpenterSession(owner))).rejects.toThrow("Not authorized");
  });
});

describe("getInvoice", () => {
  it("returns an invoice with its line items", async () => {
    const { owner, customer } = await setup();
    const invoice = await insertTestInvoice({ organizationId: owner.organizationId, customerId: customer.id });
    cleanupInvoices.push(invoice.id);
    await db.insert(invoiceLineItems).values({
      organizationId: owner.organizationId,
      invoiceId: invoice.id,
      position: 1,
      description: "Test line",
      quantity: 2,
      costPricePerUnit: 100,
      sellPricePerUnit: 150,
    });

    const result = await getInvoice(ownerSession(owner), invoice.id);
    expect(result.id).toBe(invoice.id);
    expect(result.lineItems).toHaveLength(1);
    expect(result.lineItems[0].description).toBe("Test line");
  });

  it("rejects a non-owner session", async () => {
    const { owner, customer } = await setup();
    const invoice = await insertTestInvoice({ organizationId: owner.organizationId, customerId: customer.id });
    cleanupInvoices.push(invoice.id);
    await expect(getInvoice(carpenterSession(owner), invoice.id)).rejects.toThrow("Not authorized");
  });
});

describe("markInvoicePaid", () => {
  it("marks a sent invoice as paid, setting paidAt", async () => {
    const { owner, customer } = await setup();
    const invoice = await insertTestInvoice({ organizationId: owner.organizationId, customerId: customer.id, status: "sent" });
    cleanupInvoices.push(invoice.id);

    const updated = await markInvoicePaid(ownerSession(owner), invoice.id);
    expect(updated.status).toBe("paid");
    expect(updated.paidAt).not.toBeNull();
  });

  it("marks an overdue invoice as paid", async () => {
    const { owner, customer } = await setup();
    const invoice = await insertTestInvoice({ organizationId: owner.organizationId, customerId: customer.id, status: "overdue" });
    cleanupInvoices.push(invoice.id);

    const updated = await markInvoicePaid(ownerSession(owner), invoice.id);
    expect(updated.status).toBe("paid");
  });

  it("rejects marking an already-paid invoice as paid again", async () => {
    const { owner, customer } = await setup();
    const invoice = await insertTestInvoice({ organizationId: owner.organizationId, customerId: customer.id, status: "paid" });
    cleanupInvoices.push(invoice.id);

    await expect(markInvoicePaid(ownerSession(owner), invoice.id)).rejects.toThrow();
  });

  it("rejects marking a void invoice as paid", async () => {
    const { owner, customer } = await setup();
    const invoice = await insertTestInvoice({ organizationId: owner.organizationId, customerId: customer.id, status: "void" });
    cleanupInvoices.push(invoice.id);

    await expect(markInvoicePaid(ownerSession(owner), invoice.id)).rejects.toThrow();
  });

  it("rejects marking a draft invoice as paid", async () => {
    const { owner, customer } = await setup();
    const invoice = await insertTestInvoice({ organizationId: owner.organizationId, customerId: customer.id, status: "draft" });
    cleanupInvoices.push(invoice.id);

    await expect(markInvoicePaid(ownerSession(owner), invoice.id)).rejects.toThrow();
  });

  it("rejects a non-owner session", async () => {
    const { owner, customer } = await setup();
    const invoice = await insertTestInvoice({ organizationId: owner.organizationId, customerId: customer.id, status: "sent" });
    cleanupInvoices.push(invoice.id);
    await expect(markInvoicePaid(carpenterSession(owner), invoice.id)).rejects.toThrow("Not authorized");
  });

  it("fires an invoice.paid webhook whose delivered payload never leaks accessToken", async () => {
    const [org] = await db.insert(organizations).values({ name: "Org (invoices.test markInvoicePaid webhook)" }).returning();
    cleanupOrgs.push(org.id);
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    cleanupUsers.push(owner.id);
    const customer = await createTestCustomer({ organizationId: org.id });
    cleanupCustomers.push(customer.id);
    const session = ownerSession(owner);

    const { subscription } = await createWebhookSubscription(session, {
      url: "https://example.com/invoice-paid-webhook",
      eventTypes: ["invoice.paid"],
    });
    cleanupSubscriptions.push(subscription.id);

    const invoice = await insertTestInvoice({
      organizationId: org.id,
      customerId: customer.id,
      status: "sent",
      accessToken: "test-token-should-never-leak",
    });
    cleanupInvoices.push(invoice.id);

    webhookFetchMock.mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal("fetch", webhookFetchStub);

    await markInvoicePaid(session, invoice.id);

    // scheduleWebhookEvent's fallback path (after() throws outside a request
    // scope in this test environment - see lib/data/webhooks.ts) fires
    // emitWebhookEvent without awaiting it, so the delivery lands
    // asynchronously after markInvoicePaid itself has already returned.
    await vi.waitFor(() => expect(webhookFetchMock).toHaveBeenCalled(), { timeout: 5000 });

    const [, init] = webhookFetchMock.mock.calls[0];
    const body = JSON.parse(init.body as string);
    expect(body.event).toBe("invoice.paid");
    expect(body.data.id).toBe(invoice.id);
    expect(body.data.status).toBe("paid");
    expect(body.data).not.toHaveProperty("accessToken");
    expect(JSON.stringify(body.data)).not.toContain("test-token-should-never-leak");
  });
});

describe("voidInvoice", () => {
  it("voids a draft invoice", async () => {
    const { owner, customer } = await setup();
    const invoice = await insertTestInvoice({ organizationId: owner.organizationId, customerId: customer.id, status: "draft" });
    cleanupInvoices.push(invoice.id);

    const updated = await voidInvoice(ownerSession(owner), invoice.id);
    expect(updated.status).toBe("void");
  });

  it("voids a sent invoice", async () => {
    const { owner, customer } = await setup();
    const invoice = await insertTestInvoice({ organizationId: owner.organizationId, customerId: customer.id, status: "sent" });
    cleanupInvoices.push(invoice.id);

    const updated = await voidInvoice(ownerSession(owner), invoice.id);
    expect(updated.status).toBe("void");
  });

  it("rejects voiding an already-void invoice", async () => {
    const { owner, customer } = await setup();
    const invoice = await insertTestInvoice({ organizationId: owner.organizationId, customerId: customer.id, status: "void" });
    cleanupInvoices.push(invoice.id);

    await expect(voidInvoice(ownerSession(owner), invoice.id)).rejects.toThrow();
  });

  it("rejects a non-owner session", async () => {
    const { owner, customer } = await setup();
    const invoice = await insertTestInvoice({ organizationId: owner.organizationId, customerId: customer.id, status: "draft" });
    cleanupInvoices.push(invoice.id);
    await expect(voidInvoice(carpenterSession(owner), invoice.id)).rejects.toThrow("Not authorized");
  });
});

describe("generateInvoiceFromQuote", () => {
  it("generates a draft invoice from an accepted quote, copying its line items 1:1", async () => {
    const { owner, customer } = await setup();
    const quote = await insertTestQuote({ organizationId: owner.organizationId, customerId: customer.id, status: "accepted" });
    cleanupQuotes.push(quote.id);
    await db.insert(quoteLineItems).values([
      { organizationId: owner.organizationId, quoteId: quote.id, position: 1, description: "Line A", quantity: 2, costPricePerUnit: 100, sellPricePerUnit: 150 },
      { organizationId: owner.organizationId, quoteId: quote.id, position: 2, description: "Line B", quantity: 1, costPricePerUnit: 500, sellPricePerUnit: 700 },
    ]);

    const invoice = await generateInvoiceFromQuote(ownerSession(owner), quote.id);
    cleanupInvoices.push(invoice.id);

    expect(invoice.status).toBe("draft");
    expect(invoice.quoteId).toBe(quote.id);
    expect(invoice.invoiceNumber).toMatch(/^F-\d{4}-\d{4}$/);

    const detail = await getInvoice(ownerSession(owner), invoice.id);
    expect(detail.lineItems).toHaveLength(2);
    expect(detail.lineItems.map((l) => l.description)).toEqual(["Line A", "Line B"]);
    expect(detail.lineItems[0].quantity).toBe(2);
    expect(detail.lineItems[0].costPricePerUnit).toBe(100);
    expect(detail.lineItems[0].sellPricePerUnit).toBe(150);
    expect(detail.lineItems[0].sourceHoursEntryId).toBeNull();
    expect(detail.lineItems[0].sourceMaterialId).toBeNull();
  });

  it("carries the quote's customerId and projectId onto the invoice", async () => {
    const { owner, customer } = await setup();
    const project = await createTestProject({ organizationId: owner.organizationId });
    cleanupProjects.push(project.id);
    const quote = await insertTestQuote({ organizationId: owner.organizationId, customerId: customer.id, projectId: project.id, status: "accepted" });
    cleanupQuotes.push(quote.id);
    await db.insert(quoteLineItems).values({ organizationId: owner.organizationId, quoteId: quote.id, position: 1, description: "Line A", quantity: 1, costPricePerUnit: 100, sellPricePerUnit: 150 });

    const invoice = await generateInvoiceFromQuote(ownerSession(owner), quote.id);
    cleanupInvoices.push(invoice.id);

    expect(invoice.customerId).toBe(customer.id);
    expect(invoice.projectId).toBe(project.id);
  });

  it("assigns sequential F-YYYY-NNNN invoice numbers per organization", async () => {
    const { owner, customer } = await setup();
    const quoteA = await insertTestQuote({ organizationId: owner.organizationId, customerId: customer.id, status: "accepted" });
    cleanupQuotes.push(quoteA.id);
    await db.insert(quoteLineItems).values({ organizationId: owner.organizationId, quoteId: quoteA.id, position: 1, description: "A", quantity: 1, costPricePerUnit: 1, sellPricePerUnit: 1 });
    const quoteB = await insertTestQuote({ organizationId: owner.organizationId, customerId: customer.id, status: "accepted" });
    cleanupQuotes.push(quoteB.id);
    await db.insert(quoteLineItems).values({ organizationId: owner.organizationId, quoteId: quoteB.id, position: 1, description: "B", quantity: 1, costPricePerUnit: 1, sellPricePerUnit: 1 });

    const invoiceA = await generateInvoiceFromQuote(ownerSession(owner), quoteA.id);
    cleanupInvoices.push(invoiceA.id);
    const invoiceB = await generateInvoiceFromQuote(ownerSession(owner), quoteB.id);
    cleanupInvoices.push(invoiceB.id);

    const prefix = invoiceA.invoiceNumber.slice(0, invoiceA.invoiceNumber.lastIndexOf("-") + 1);
    const seqA = parseInt(invoiceA.invoiceNumber.slice(prefix.length), 10);
    const seqB = parseInt(invoiceB.invoiceNumber.slice(prefix.length), 10);
    expect(seqB).toBe(seqA + 1);
  });

  it("rejects generating from a quote that is not accepted", async () => {
    const { owner, customer } = await setup();
    const quote = await insertTestQuote({ organizationId: owner.organizationId, customerId: customer.id, status: "sent" });
    cleanupQuotes.push(quote.id);
    await db.insert(quoteLineItems).values({ organizationId: owner.organizationId, quoteId: quote.id, position: 1, description: "A", quantity: 1, costPricePerUnit: 1, sellPricePerUnit: 1 });

    await expect(generateInvoiceFromQuote(ownerSession(owner), quote.id)).rejects.toThrow();
  });

  it("rejects a non-owner session", async () => {
    const { owner, customer } = await setup();
    const quote = await insertTestQuote({ organizationId: owner.organizationId, customerId: customer.id, status: "accepted" });
    cleanupQuotes.push(quote.id);
    await expect(generateInvoiceFromQuote(carpenterSession(owner), quote.id)).rejects.toThrow("Not authorized");
  });
});

describe("generateInvoiceFromProject", () => {
  async function setupProject() {
    const [org] = await db.insert(organizations).values({ name: `Billing Project Org ${Math.random().toString(36).slice(2, 8)}` }).returning();
    cleanupOrgs.push(org.id);
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    cleanupUsers.push(owner.id);
    const customer = await createTestCustomer({ organizationId: org.id });
    cleanupCustomers.push(customer.id);
    const project = await createTestProject({ organizationId: org.id });
    cleanupProjects.push(project.id);
    await db.update(projects).set({ customerId: customer.id }).where(eq(projects.id, project.id));
    return { owner, customer, project };
  }

  it("rejects generating from a project when defaultHourlyBillingRate is unset", async () => {
    const { owner, project } = await setupProject();
    await expect(generateInvoiceFromProject(ownerSession(owner), project.id)).rejects.toThrow();
  });

  it("rejects generating from a project when defaultMaterialMarkupPercent is unset", async () => {
    const { owner, project } = await setupProject();
    await db.update(organizations).set({ defaultHourlyBillingRate: 450, defaultMaterialMarkupPercent: null }).where(eq(organizations.id, owner.organizationId));
    await expect(generateInvoiceFromProject(ownerSession(owner), project.id)).rejects.toThrow();
  });

  it("rejects generating from a project with no customer", async () => {
    const [org] = await db.insert(organizations).values({ name: `Billing Project Org ${Math.random().toString(36).slice(2, 8)}` }).returning();
    cleanupOrgs.push(org.id);
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    cleanupUsers.push(owner.id);
    const project = await createTestProject({ organizationId: org.id });
    cleanupProjects.push(project.id);
    await updateBillingRates(ownerSession(owner), { defaultHourlyBillingRate: 450, defaultMaterialMarkupPercent: 10 });
    await expect(generateInvoiceFromProject(ownerSession(owner), project.id)).rejects.toThrow();
  });

  it("generates an invoice pricing logged hours at the org's defaultHourlyBillingRate", async () => {
    const { owner, project } = await setupProject();
    await updateBillingRates(ownerSession(owner), { defaultHourlyBillingRate: 450, defaultMaterialMarkupPercent: 10 });
    const carpenter = await createTestUser({ role: "carpenter", organizationId: owner.organizationId });
    cleanupUsers.push(carpenter.id);
    const today = copenhagenDateString(new Date());
    const startedAt = copenhagenDateTimeToUTC(today, "07:00");
    const endedAt = new Date(startedAt.getTime() + 4 * 3600000);
    await db.insert(timeEntries).values({ organizationId: owner.organizationId, userId: carpenter.id, projectId: project.id, type: "work", startedAt, endedAt });

    const result = await generateInvoiceFromProject(ownerSession(owner), project.id);
    cleanupInvoices.push(result.invoice.id);

    expect(result.invoice.status).toBe("draft");
    expect(result.invoice.projectId).toBe(project.id);
    expect(result.invoice.quoteId).toBeNull();

    const detail = await getInvoice(ownerSession(owner), result.invoice.id);
    const hoursLines = detail.lineItems.filter((l) => l.sourceHoursEntryId !== null);
    expect(hoursLines).toHaveLength(1);
    expect(hoursLines[0].quantity).toBe(4);
    expect(hoursLines[0].sellPricePerUnit).toBe(450);
    expect(hoursLines[0].costPricePerUnit).toBe(0);
  });

  it("prices logged hours at the carpenter's historical cost rate on record", async () => {
    const { owner, project } = await setupProject();
    await updateBillingRates(ownerSession(owner), { defaultHourlyBillingRate: 450, defaultMaterialMarkupPercent: 10 });
    const carpenter = await createTestUser({ role: "carpenter", organizationId: owner.organizationId });
    cleanupUsers.push(carpenter.id);
    await db.insert(userCostRates).values({ userId: carpenter.id, hourlyCostRate: 250, overheadPercent: 0, effectiveFrom: "2020-01-01" });
    const today = copenhagenDateString(new Date());
    const startedAt = copenhagenDateTimeToUTC(today, "07:00");
    const endedAt = new Date(startedAt.getTime() + 2 * 3600000);
    await db.insert(timeEntries).values({ organizationId: owner.organizationId, userId: carpenter.id, projectId: project.id, type: "work", startedAt, endedAt });

    const result = await generateInvoiceFromProject(ownerSession(owner), project.id);
    cleanupInvoices.push(result.invoice.id);

    const detail = await getInvoice(ownerSession(owner), result.invoice.id);
    const hoursLines = detail.lineItems.filter((l) => l.sourceHoursEntryId !== null);
    expect(hoursLines).toHaveLength(1);
    expect(hoursLines[0].costPricePerUnit).toBe(250);
  });

  it("picks the cost rate whose effectiveFrom is the latest at-or-before the entry's date, not the most recently inserted row and not a future-dated one", async () => {
    const { owner, project } = await setupProject();
    await updateBillingRates(ownerSession(owner), { defaultHourlyBillingRate: 450, defaultMaterialMarkupPercent: 10 });
    const carpenter = await createTestUser({ role: "carpenter", organizationId: owner.organizationId });
    cleanupUsers.push(carpenter.id);
    // Inserted in an order where the correct winner (300) is neither the
    // most recently inserted row nor the row with the overall-latest
    // effectiveFrom (999, future-dated) - only costRateForUserAt's
    // effectiveFrom <= entry-date, then-latest-wins ordering picks it.
    await db.insert(userCostRates).values({ userId: carpenter.id, hourlyCostRate: 300, overheadPercent: 0, effectiveFrom: "2024-01-01" });
    await db.insert(userCostRates).values({ userId: carpenter.id, hourlyCostRate: 200, overheadPercent: 0, effectiveFrom: "2020-01-01" });
    await db.insert(userCostRates).values({ userId: carpenter.id, hourlyCostRate: 999, overheadPercent: 0, effectiveFrom: "2099-01-01" });
    const today = copenhagenDateString(new Date());
    const startedAt = copenhagenDateTimeToUTC(today, "07:00");
    const endedAt = new Date(startedAt.getTime() + 2 * 3600000);
    await db.insert(timeEntries).values({ organizationId: owner.organizationId, userId: carpenter.id, projectId: project.id, type: "work", startedAt, endedAt });

    const result = await generateInvoiceFromProject(ownerSession(owner), project.id);
    cleanupInvoices.push(result.invoice.id);

    const detail = await getInvoice(ownerSession(owner), result.invoice.id);
    const hoursLines = detail.lineItems.filter((l) => l.sourceHoursEntryId !== null);
    expect(hoursLines[0].costPricePerUnit).toBe(300);
  });

  it("resolves each billable entry's cost rate against its own carpenter's history, not another carpenter's, when batching lookups across multiple carpenters", async () => {
    const { owner, project } = await setupProject();
    await updateBillingRates(ownerSession(owner), { defaultHourlyBillingRate: 450, defaultMaterialMarkupPercent: 10 });
    const carpenterA = await createTestUser({ role: "carpenter", organizationId: owner.organizationId });
    cleanupUsers.push(carpenterA.id);
    const carpenterB = await createTestUser({ role: "carpenter", organizationId: owner.organizationId });
    cleanupUsers.push(carpenterB.id);
    await db.insert(userCostRates).values({ userId: carpenterA.id, hourlyCostRate: 250, overheadPercent: 0, effectiveFrom: "2020-01-01" });
    await db.insert(userCostRates).values({ userId: carpenterB.id, hourlyCostRate: 300, overheadPercent: 0, effectiveFrom: "2020-01-01" });
    const today = copenhagenDateString(new Date());
    const startedAtA = copenhagenDateTimeToUTC(today, "07:00");
    await db.insert(timeEntries).values({ organizationId: owner.organizationId, userId: carpenterA.id, projectId: project.id, type: "work", startedAt: startedAtA, endedAt: new Date(startedAtA.getTime() + 2 * 3600000) });
    const startedAtB = copenhagenDateTimeToUTC(today, "10:00");
    await db.insert(timeEntries).values({ organizationId: owner.organizationId, userId: carpenterB.id, projectId: project.id, type: "work", startedAt: startedAtB, endedAt: new Date(startedAtB.getTime() + 3 * 3600000) });

    const result = await generateInvoiceFromProject(ownerSession(owner), project.id);
    cleanupInvoices.push(result.invoice.id);

    const detail = await getInvoice(ownerSession(owner), result.invoice.id);
    const hoursLines = detail.lineItems.filter((l) => l.sourceHoursEntryId !== null);
    expect(hoursLines).toHaveLength(2);
    const costByQuantity = Object.fromEntries(hoursLines.map((l) => [l.quantity, l.costPricePerUnit]));
    expect(costByQuantity[2]).toBe(250);
    expect(costByQuantity[3]).toBe(300);
  });

  it("rolls up hours logged against a descendant Etape when invoicing the top-level project", async () => {
    const { owner, project } = await setupProject();
    await updateBillingRates(ownerSession(owner), { defaultHourlyBillingRate: 450, defaultMaterialMarkupPercent: 10 });
    const etape = await createTestProject({ organizationId: owner.organizationId, parentProjectId: project.id });
    const carpenter = await createTestUser({ role: "carpenter", organizationId: owner.organizationId });
    cleanupUsers.push(carpenter.id);
    const today = copenhagenDateString(new Date());
    const startedAt = copenhagenDateTimeToUTC(today, "08:00");
    const endedAt = new Date(startedAt.getTime() + 3 * 3600000);
    const [entry] = await db
      .insert(timeEntries)
      .values({ organizationId: owner.organizationId, userId: carpenter.id, projectId: etape.id, type: "work", startedAt, endedAt })
      .returning();

    try {
      const result = await generateInvoiceFromProject(ownerSession(owner), project.id);
      cleanupInvoices.push(result.invoice.id);

      const detail = await getInvoice(ownerSession(owner), result.invoice.id);
      const hoursLines = detail.lineItems.filter((l) => l.sourceHoursEntryId !== null);
      expect(hoursLines).toHaveLength(1);
      expect(hoursLines[0].quantity).toBe(3);
    } finally {
      // Entry, then etape, then (via cleanupProjects) the top-level project -
      // a parent can't be deleted while a child still points at it, either
      // via time_entries.project_id or projects.parent_project_id, same
      // ordering project-hours-tree.test.ts's own rollup test follows. Not
      // pushed to cleanupProjects (that list's afterEach processes in push
      // order, parent-first, which would hit the same FK ordering problem).
      await db.delete(timeEntries).where(eq(timeEntries.id, entry.id));
      await deleteTestProject(etape.id);
    }
  });

  it("generates an invoice pricing a fulfilled material at its cost plus the org's markup", async () => {
    const { owner, project } = await setupProject();
    await updateBillingRates(ownerSession(owner), { defaultHourlyBillingRate: 450, defaultMaterialMarkupPercent: 10 });
    const supplier = await createSupplier(ownerSession(owner), { name: `Test Supplier ${Math.random().toString(36).slice(2, 8)}` });
    cleanupSuppliers.push({ session: ownerSession(owner), id: supplier.id });
    const [catalogItem] = await db
      .insert(supplierCatalogItems)
      .values({ organizationId: owner.organizationId, supplierId: supplier.id, name: "Spunset bræt", unitPrice: 200 })
      .returning();
    cleanupCatalogItems.push(catalogItem.id);
    const [request] = await db
      .insert(materialRequests)
      .values({ organizationId: owner.organizationId, projectId: project.id, requestedBy: owner.id, item: "Spunset bræt", quantity: "10 stk", status: "fulfilled", catalogItemId: catalogItem.id })
      .returning();
    cleanupMaterialRequests.push(request.id);

    const result = await generateInvoiceFromProject(ownerSession(owner), project.id);
    cleanupInvoices.push(result.invoice.id);

    const detail = await getInvoice(ownerSession(owner), result.invoice.id);
    const materialLines = detail.lineItems.filter((l) => l.sourceMaterialId !== null);
    expect(materialLines).toHaveLength(1);
    expect(materialLines[0].costPricePerUnit).toBe(200);
    expect(materialLines[0].sellPricePerUnit).toBe(220);
    expect(result.skippedMaterials).toEqual([]);
  });

  it("skips (does not zero-price) a material with no recorded cost, returning it in skippedMaterials", async () => {
    const { owner, project } = await setupProject();
    await updateBillingRates(ownerSession(owner), { defaultHourlyBillingRate: 450, defaultMaterialMarkupPercent: 10 });
    const [request] = await db
      .insert(materialRequests)
      .values({ organizationId: owner.organizationId, projectId: project.id, requestedBy: owner.id, item: "Ukendt materiale", quantity: "5 stk", status: "fulfilled" })
      .returning();
    cleanupMaterialRequests.push(request.id);

    const result = await generateInvoiceFromProject(ownerSession(owner), project.id);
    cleanupInvoices.push(result.invoice.id);

    const detail = await getInvoice(ownerSession(owner), result.invoice.id);
    expect(detail.lineItems.filter((l) => l.sourceMaterialId !== null)).toHaveLength(0);
    expect(result.skippedMaterials).toEqual(["Ukendt materiale"]);
  });

  it("prices multiple material requests independently - via PO line, via catalog item, and unmatched - when batching their lookups in one call", async () => {
    const { owner, project } = await setupProject();
    await updateBillingRates(ownerSession(owner), { defaultHourlyBillingRate: 450, defaultMaterialMarkupPercent: 10 });
    const supplier = await createSupplier(ownerSession(owner), { name: `Test Supplier ${Math.random().toString(36).slice(2, 8)}` });
    cleanupSuppliers.push({ session: ownerSession(owner), id: supplier.id });

    // Matched via a linked PO line item - its unitPrice must win over the
    // catalog item's own (999), same as the single-request case.
    const [catalogItemWithPoLine] = await db
      .insert(supplierCatalogItems)
      .values({ organizationId: owner.organizationId, supplierId: supplier.id, name: "Rem med PO-linje", unitPrice: 999 })
      .returning();
    cleanupCatalogItems.push(catalogItemWithPoLine.id);
    const [requestWithPoLine] = await db
      .insert(materialRequests)
      .values({ organizationId: owner.organizationId, projectId: project.id, requestedBy: owner.id, item: "Rem med PO-linje", quantity: "3 stk", status: "fulfilled", catalogItemId: catalogItemWithPoLine.id })
      .returning();
    cleanupMaterialRequests.push(requestWithPoLine.id);
    const [po] = await db.insert(purchaseOrders).values({ organizationId: owner.organizationId, projectId: project.id, supplierId: supplier.id, status: "received" }).returning();
    cleanupPurchaseOrders.push(po.id);
    await db.insert(purchaseOrderLineItems).values({ organizationId: owner.organizationId, purchaseOrderId: po.id, catalogItemId: catalogItemWithPoLine.id, materialRequestId: requestWithPoLine.id, description: "Rem med PO-linje", quantity: 3, unitPrice: 150, lineTotal: 450 });

    // Matched via its catalog item only - no PO line at all.
    const [catalogItemOnly] = await db
      .insert(supplierCatalogItems)
      .values({ organizationId: owner.organizationId, supplierId: supplier.id, name: "Bræt via katalog", unitPrice: 80 })
      .returning();
    cleanupCatalogItems.push(catalogItemOnly.id);
    const [requestViaCatalog] = await db
      .insert(materialRequests)
      .values({ organizationId: owner.organizationId, projectId: project.id, requestedBy: owner.id, item: "Bræt via katalog", quantity: "5 stk", status: "fulfilled", catalogItemId: catalogItemOnly.id })
      .returning();
    cleanupMaterialRequests.push(requestViaCatalog.id);

    // Unmatched - neither a PO line nor a catalog item - must be skipped.
    const [requestUnmatched] = await db
      .insert(materialRequests)
      .values({ organizationId: owner.organizationId, projectId: project.id, requestedBy: owner.id, item: "Ukendt materiale 2", quantity: "1 stk", status: "fulfilled" })
      .returning();
    cleanupMaterialRequests.push(requestUnmatched.id);

    const result = await generateInvoiceFromProject(ownerSession(owner), project.id);
    cleanupInvoices.push(result.invoice.id);

    const detail = await getInvoice(ownerSession(owner), result.invoice.id);
    const materialLines = detail.lineItems.filter((l) => l.sourceMaterialId !== null);
    expect(materialLines).toHaveLength(2);
    const byRequestId = Object.fromEntries(materialLines.map((l) => [l.sourceMaterialId, l]));
    expect(byRequestId[requestWithPoLine.id].costPricePerUnit).toBe(150);
    expect(byRequestId[requestViaCatalog.id].costPricePerUnit).toBe(80);
    expect(result.skippedMaterials).toEqual(["Ukendt materiale 2"]);
  });

  it("excludes an hours entry already invoiced on a prior generateInvoiceFromProject call", async () => {
    const { owner, project } = await setupProject();
    await updateBillingRates(ownerSession(owner), { defaultHourlyBillingRate: 450, defaultMaterialMarkupPercent: 10 });
    const carpenter = await createTestUser({ role: "carpenter", organizationId: owner.organizationId });
    cleanupUsers.push(carpenter.id);
    const today = copenhagenDateString(new Date());
    const firstStart = copenhagenDateTimeToUTC(today, "07:00");
    await db.insert(timeEntries).values({ organizationId: owner.organizationId, userId: carpenter.id, projectId: project.id, type: "work", startedAt: firstStart, endedAt: new Date(firstStart.getTime() + 4 * 3600000) });

    const firstResult = await generateInvoiceFromProject(ownerSession(owner), project.id);
    cleanupInvoices.push(firstResult.invoice.id);
    const firstDetail = await getInvoice(ownerSession(owner), firstResult.invoice.id);
    expect(firstDetail.lineItems.filter((l) => l.sourceHoursEntryId !== null)).toHaveLength(1);

    const secondStart = copenhagenDateTimeToUTC(today, "13:00");
    await db.insert(timeEntries).values({ organizationId: owner.organizationId, userId: carpenter.id, projectId: project.id, type: "work", startedAt: secondStart, endedAt: new Date(secondStart.getTime() + 2 * 3600000) });

    const secondResult = await generateInvoiceFromProject(ownerSession(owner), project.id);
    cleanupInvoices.push(secondResult.invoice.id);
    const secondDetail = await getInvoice(ownerSession(owner), secondResult.invoice.id);
    const secondHoursLines = secondDetail.lineItems.filter((l) => l.sourceHoursEntryId !== null);
    expect(secondHoursLines).toHaveLength(1);
    expect(secondHoursLines[0].quantity).toBe(2);
  });

  it("rejects a non-owner session", async () => {
    const { owner, project } = await setupProject();
    await updateBillingRates(ownerSession(owner), { defaultHourlyBillingRate: 450, defaultMaterialMarkupPercent: 10 });
    await expect(generateInvoiceFromProject(carpenterSession(owner), project.id)).rejects.toThrow("Not authorized");
  });
});

/**
 * Shared by describe("sendInvoice") and describe("public token-based
 * access") below - both need the real sendInvoice with email mocked out.
 * Same vi.resetModules()+vi.doMock pattern as lib/data/quotes.test.ts's own
 * importMockedSendQuote.
 */
async function importMockedSendInvoice(
  result: { ok: true; providerMessageId: string } | { ok: false; error: string },
  smsResult: { ok: true; providerMessageId: string } | { ok: false; error: string } = { ok: false, error: "SMS-afsendelse er ikke konfigureret endnu" }
) {
  vi.resetModules();
  const sendEmailMock = vi.fn().mockImplementation(async () => result);
  const sendSmsMock = vi.fn().mockImplementation(async () => smsResult);
  vi.doMock("@/lib/email", () => ({ sendEmail: sendEmailMock }));
  vi.doMock("@/lib/sms", () => ({ sendSms: sendSmsMock }));
  const mod = await import("./invoices");
  return {
    sendEmailMock,
    sendSmsMock,
    sendInvoice: mod.sendInvoice,
    sendInvoiceReminder: mod.sendInvoiceReminder,
    getInvoiceByToken: mod.getInvoiceByToken,
    recordInvoiceView: mod.recordInvoiceView,
    getInvoicePdfData: mod.getInvoicePdfData,
  };
}

async function setupSendableInvoice() {
  const { owner, customer } = await setup();
  await db.update(customers).set({ email: `kunde-${Math.random().toString(36).slice(2, 8)}@example.dk` }).where(eq(customers.id, customer.id));
  const invoice = await insertTestInvoice({ organizationId: owner.organizationId, customerId: customer.id, status: "draft" });
  cleanupInvoices.push(invoice.id);
  await db.insert(invoiceLineItems).values({ organizationId: owner.organizationId, invoiceId: invoice.id, position: 1, description: "Arbejde", quantity: 1, costPricePerUnit: 100, sellPricePerUnit: 150 });
  return { owner, customer, invoice };
}

describe("sendInvoice", () => {
  it("sends a draft invoice, setting issuedAt/dueAt/accessToken/status", async () => {
    const { owner, invoice } = await setupSendableInvoice();
    const { sendInvoice } = await importMockedSendInvoice({ ok: true, providerMessageId: "msg-1" });

    const updated = await sendInvoice(ownerSession(owner), invoice.id);

    expect(updated.status).toBe("sent");
    expect(updated.issuedAt).not.toBeNull();
    expect(updated.dueAt).not.toBeNull();
    expect(updated.accessToken).not.toBeNull();
  });

  it("rejects sending an invoice with no line items", async () => {
    const { owner, customer } = await setup();
    await db.update(customers).set({ email: "kunde@example.dk" }).where(eq(customers.id, customer.id));
    const invoice = await insertTestInvoice({ organizationId: owner.organizationId, customerId: customer.id, status: "draft" });
    cleanupInvoices.push(invoice.id);
    const { sendInvoice } = await importMockedSendInvoice({ ok: true, providerMessageId: "msg-2" });

    await expect(sendInvoice(ownerSession(owner), invoice.id)).rejects.toThrow();
  });

  it("rejects sending an already-sent invoice", async () => {
    const { owner, invoice } = await setupSendableInvoice();
    const { sendInvoice } = await importMockedSendInvoice({ ok: true, providerMessageId: "msg-3" });
    await sendInvoice(ownerSession(owner), invoice.id);

    await expect(sendInvoice(ownerSession(owner), invoice.id)).rejects.toThrow();
  });

  it("rejects when the customer has no email on record", async () => {
    const { owner, customer } = await setup();
    const invoice = await insertTestInvoice({ organizationId: owner.organizationId, customerId: customer.id, status: "draft" });
    cleanupInvoices.push(invoice.id);
    await db.insert(invoiceLineItems).values({ organizationId: owner.organizationId, invoiceId: invoice.id, position: 1, description: "Arbejde", quantity: 1, costPricePerUnit: 100, sellPricePerUnit: 150 });
    const { sendInvoice } = await importMockedSendInvoice({ ok: true, providerMessageId: "msg-4" });

    await expect(sendInvoice(ownerSession(owner), invoice.id)).rejects.toThrow();
  });

  it("rejects a non-owner session", async () => {
    const { owner, invoice } = await setupSendableInvoice();
    const { sendInvoice } = await importMockedSendInvoice({ ok: true, providerMessageId: "msg-5" });
    await expect(sendInvoice(carpenterSession(owner), invoice.id)).rejects.toThrow("Not authorized");
  });

  it("uses the customer's paymentTermsDays for dueAt when set, falling back to 14 when it's null", async () => {
    const { owner, customer, invoice } = await setupSendableInvoice();
    await db.update(customers).set({ paymentTermsDays: 30 }).where(eq(customers.id, customer.id));
    const { sendInvoice } = await importMockedSendInvoice({ ok: true, providerMessageId: "msg-terms" });

    const updated = await sendInvoice(ownerSession(owner), invoice.id);
    expect(updated.issuedAt).not.toBeNull();
    expect(updated.dueAt).toBe(addDays(updated.issuedAt!, 30));
  });

  it("computes dueAt as 14 calendar days later, not 336 raw hours later, across Denmark's spring DST transition", async () => {
    const { owner, invoice } = await setupSendableInvoice();
    const { sendInvoice } = await importMockedSendInvoice({ ok: true, providerMessageId: "msg-dst" });

    const originalTZ = process.env.TZ;
    process.env.TZ = "UTC";
    // 2026-03-20 23:30 Copenhagen local time (CET, UTC+1 - the 2026-03-29
    // spring-forward hasn't happened yet). Raw millisecond arithmetic
    // (+14*24h on the instant) lands exactly 1 hour past local midnight on
    // 2026-04-04, because that transition drops an hour from the 14-day
    // window - the same UTC-vs-Copenhagen-local bug class CLAUDE.md's
    // Timezone Convention section warns about. addDays on the
    // already-resolved issuedAt string is immune to this.
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-03-20T22:30:00Z") });
    try {
      const updated = await sendInvoice(ownerSession(owner), invoice.id);
      expect(updated.issuedAt).toBe("2026-03-20");
      expect(updated.dueAt).toBe("2026-04-03");
    } finally {
      vi.useRealTimers();
      if (originalTZ === undefined) delete process.env.TZ;
      else process.env.TZ = originalTZ;
    }
  });
});

describe("public token-based access", () => {
  it("returns a sent invoice by its accessToken with no session", async () => {
    const { owner, customer, invoice } = await setupSendableInvoice();
    const { sendInvoice, getInvoiceByToken } = await importMockedSendInvoice({ ok: true, providerMessageId: "msg-6" });
    const sent = await sendInvoice(ownerSession(owner), invoice.id);

    const byToken = await getInvoiceByToken(sent.accessToken!);
    expect(byToken).not.toBeNull();
    expect(byToken!.id).toBe(invoice.id);
    expect(byToken!.customerName).toBe(customer.name);
    expect(byToken!.lineItems).toHaveLength(1);
  });

  it("returns null for an unknown token", async () => {
    const { getInvoiceByToken } = await importMockedSendInvoice({ ok: true, providerMessageId: "msg-7" });
    expect(await getInvoiceByToken("no-such-token")).toBeNull();
  });

  it("returns null for a draft invoice's token (none exists, but guards the null case explicitly)", async () => {
    const { owner, customer } = await setup();
    const invoice = await insertTestInvoice({ organizationId: owner.organizationId, customerId: customer.id, status: "draft" });
    cleanupInvoices.push(invoice.id);
    const { getInvoiceByToken } = await importMockedSendInvoice({ ok: true, providerMessageId: "msg-draft-token" });

    expect(invoice.accessToken).toBeNull();
    expect(await getInvoiceByToken("some-arbitrary-token-matching-nothing")).toBeNull();
  });

  it("recordInvoiceView increments viewCount and sets lastViewedAt", async () => {
    const { owner, invoice } = await setupSendableInvoice();
    const { sendInvoice, recordInvoiceView, getInvoiceByToken } = await importMockedSendInvoice({ ok: true, providerMessageId: "msg-8" });
    const sent = await sendInvoice(ownerSession(owner), invoice.id);

    await recordInvoiceView(sent.accessToken!);
    const byToken = await getInvoiceByToken(sent.accessToken!);
    expect(byToken!.viewCount).toBe(1);
    expect(byToken!.lastViewedAt).not.toBeNull();
  });

  it("recordInvoiceView never throws for an unknown token", async () => {
    const { recordInvoiceView } = await importMockedSendInvoice({ ok: true, providerMessageId: "msg-9" });
    await expect(recordInvoiceView("no-such-token")).resolves.toBeUndefined();
  });
});

describe("getInvoicePdfData", () => {
  it("returns everything renderInvoicePdf needs", async () => {
    const { owner, customer, invoice } = await setupSendableInvoice();
    const { getInvoicePdfData } = await importMockedSendInvoice({ ok: true, providerMessageId: "msg-10" });

    const data = await getInvoicePdfData(ownerSession(owner), invoice.id);
    expect(data.customerName).toBe(customer.name);
    expect(data.invoice.invoiceNumber).toBe(invoice.invoiceNumber);
    expect(data.lineItems).toHaveLength(1);
  });
});

describe("getInvoicesNeedingReminder", () => {
  it("returns a sent invoice 7 days past its due date with no prior reminder", async () => {
    const { owner, customer } = await setup();
    const today = copenhagenDateString(new Date());
    const invoice = await insertTestInvoice({
      organizationId: owner.organizationId,
      customerId: customer.id,
      status: "sent",
      dueAt: addDays(today, -7),
    });
    cleanupInvoices.push(invoice.id);

    const result = await getInvoicesNeedingReminder(ownerSession(owner));
    expect(result.map((i) => i.id)).toContain(invoice.id);
  });

  it("does not return a sent invoice only 3 days past its due date", async () => {
    const { owner, customer } = await setup();
    const today = copenhagenDateString(new Date());
    const invoice = await insertTestInvoice({
      organizationId: owner.organizationId,
      customerId: customer.id,
      status: "sent",
      dueAt: addDays(today, -3),
    });
    cleanupInvoices.push(invoice.id);

    const result = await getInvoicesNeedingReminder(ownerSession(owner));
    expect(result.map((i) => i.id)).not.toContain(invoice.id);
  });

  it("does not return an invoice reminded 5 days ago even if 21 days overdue", async () => {
    const { owner, customer } = await setup();
    const today = copenhagenDateString(new Date());
    const invoice = await insertTestInvoice({
      organizationId: owner.organizationId,
      customerId: customer.id,
      status: "overdue",
      dueAt: addDays(today, -25),
      lastReminderAt: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000),
    });
    cleanupInvoices.push(invoice.id);

    const result = await getInvoicesNeedingReminder(ownerSession(owner));
    expect(result.map((i) => i.id)).not.toContain(invoice.id);
  });

  it("returns an invoice reminded 15 days ago and 21+ days overdue, for the second/firmer reminder", async () => {
    const { owner, customer } = await setup();
    const today = copenhagenDateString(new Date());
    const invoice = await insertTestInvoice({
      organizationId: owner.organizationId,
      customerId: customer.id,
      status: "overdue",
      dueAt: addDays(today, -25),
      lastReminderAt: new Date(Date.now() - 15 * 24 * 60 * 60 * 1000),
    });
    cleanupInvoices.push(invoice.id);

    const result = await getInvoicesNeedingReminder(ownerSession(owner));
    expect(result.map((i) => i.id)).toContain(invoice.id);
  });

  it("does not return a paid or void invoice regardless of how overdue its dueAt is", async () => {
    const { owner, customer } = await setup();
    const today = copenhagenDateString(new Date());
    const dueAt = addDays(today, -60);
    const paid = await insertTestInvoice({ organizationId: owner.organizationId, customerId: customer.id, status: "paid", dueAt });
    cleanupInvoices.push(paid.id);
    const voided = await insertTestInvoice({ organizationId: owner.organizationId, customerId: customer.id, status: "void", dueAt });
    cleanupInvoices.push(voided.id);

    const result = await getInvoicesNeedingReminder(ownerSession(owner));
    const ids = result.map((i) => i.id);
    expect(ids).not.toContain(paid.id);
    expect(ids).not.toContain(voided.id);
  });

  it("rejects a non-owner session", async () => {
    const { owner } = await setup();
    await expect(getInvoicesNeedingReminder(carpenterSession(owner))).rejects.toThrow("Not authorized");
  });
});

describe("sendInvoiceReminder", () => {
  async function setupOverdueInvoice(statusOverride: "sent" | "overdue" = "sent") {
    const { owner, customer } = await setup();
    await db.update(customers).set({ email: `kunde-${Math.random().toString(36).slice(2, 8)}@example.dk` }).where(eq(customers.id, customer.id));
    const today = copenhagenDateString(new Date());
    const invoice = await insertTestInvoice({
      organizationId: owner.organizationId,
      customerId: customer.id,
      status: statusOverride,
      dueAt: addDays(today, -7),
      accessToken: `test-token-${Math.random().toString(36).slice(2, 10)}`,
    });
    cleanupInvoices.push(invoice.id);
    return { owner, customer, invoice };
  }

  it("sets status to overdue and bumps lastReminderAt/reminderCount", async () => {
    const { owner, invoice } = await setupOverdueInvoice("sent");
    const { sendInvoiceReminder, sendEmailMock } = await importMockedSendInvoice({ ok: true, providerMessageId: "msg-reminder-1" });

    const updated = await sendInvoiceReminder(ownerSession(owner), invoice.id);

    expect(updated.status).toBe("overdue");
    expect(updated.lastReminderAt).not.toBeNull();
    expect(updated.reminderCount).toBe(1);
    expect(sendEmailMock).toHaveBeenCalledTimes(1);
  });

  it("reuses the invoice's existing accessToken rather than minting a new one", async () => {
    const { owner, invoice } = await setupOverdueInvoice("overdue");
    const { sendInvoiceReminder, sendEmailMock } = await importMockedSendInvoice({ ok: true, providerMessageId: "msg-reminder-2" });

    const updated = await sendInvoiceReminder(ownerSession(owner), invoice.id);

    expect(updated.accessToken).toBe(invoice.accessToken);
    const [, , body] = sendEmailMock.mock.calls[0];
    expect(body).toContain(invoice.accessToken);
  });

  it("rejects a non-owner session", async () => {
    const { owner, invoice } = await setupOverdueInvoice("sent");
    const { sendInvoiceReminder } = await importMockedSendInvoice({ ok: true, providerMessageId: "msg-reminder-3" });
    await expect(sendInvoiceReminder(carpenterSession(owner), invoice.id)).rejects.toThrow("Not authorized");
  });

  it("also sends an SMS reminder when the customer has a phone number on file", async () => {
    const { owner, customer, invoice } = await setupOverdueInvoice("sent");
    await db.update(customers).set({ phone: "12345678" }).where(eq(customers.id, customer.id));
    const { sendInvoiceReminder, sendSmsMock } = await importMockedSendInvoice(
      { ok: true, providerMessageId: "msg-reminder-sms-1" },
      { ok: true, providerMessageId: "sms-1" }
    );

    await sendInvoiceReminder(ownerSession(owner), invoice.id);

    expect(sendSmsMock).toHaveBeenCalledTimes(1);
    expect(sendSmsMock).toHaveBeenCalledWith("4512345678", expect.stringContaining(invoice.invoiceNumber));
  });

  it("sends the SMS to the primary contact's phone rather than the customer's own, when both are set", async () => {
    const { owner, customer, invoice } = await setupOverdueInvoice("sent");
    await db.update(customers).set({ phone: "12345678" }).where(eq(customers.id, customer.id));
    await db.insert(customerContacts).values({
      organizationId: owner.organizationId,
      customerId: customer.id,
      name: "Primær kontakt",
      phone: "87654321",
      isPrimary: true,
    });
    const { sendInvoiceReminder, sendSmsMock } = await importMockedSendInvoice(
      { ok: true, providerMessageId: "msg-reminder-sms-2" },
      { ok: true, providerMessageId: "sms-2" }
    );

    await sendInvoiceReminder(ownerSession(owner), invoice.id);

    expect(sendSmsMock).toHaveBeenCalledWith("4587654321", expect.anything());
  });

  it("does not call sendSms when neither the customer nor its primary contact has a phone number, and the reminder still succeeds", async () => {
    const { owner, invoice } = await setupOverdueInvoice("sent");
    const { sendInvoiceReminder, sendEmailMock, sendSmsMock } = await importMockedSendInvoice({ ok: true, providerMessageId: "msg-reminder-sms-3" });

    const updated = await sendInvoiceReminder(ownerSession(owner), invoice.id);

    expect(sendSmsMock).not.toHaveBeenCalled();
    expect(sendEmailMock).toHaveBeenCalledTimes(1);
    expect(updated.status).toBe("overdue");
  });

  it("still succeeds (email reminder unaffected) when the SMS send fails", async () => {
    const { owner, customer, invoice } = await setupOverdueInvoice("sent");
    await db.update(customers).set({ phone: "12345678" }).where(eq(customers.id, customer.id));
    const { sendInvoiceReminder } = await importMockedSendInvoice(
      { ok: true, providerMessageId: "msg-reminder-sms-4" },
      { ok: false, error: "SMS'en kunne ikke sendes. Tjek nummeret, og prøv igen." }
    );

    const updated = await sendInvoiceReminder(ownerSession(owner), invoice.id);

    expect(updated.status).toBe("overdue");
    expect(updated.reminderCount).toBe(1);
  });

  // Previously unreachable in practice: only the cron route called this
  // function, and getInvoicesNeedingReminder already date-gates its
  // candidates. Task 6 added a manual "Send påmindelse" button reachable the
  // moment an invoice is sent, before dueAt has passed - this guards the
  // data layer itself rather than relying on every caller to check first.
  it("refuses a reminder for a sent invoice whose due date hasn't passed yet", async () => {
    const { owner, customer } = await setup();
    const today = copenhagenDateString(new Date());
    const invoice = await insertTestInvoice({
      organizationId: owner.organizationId,
      customerId: customer.id,
      status: "sent",
      dueAt: addDays(today, 7),
      accessToken: `test-token-${Math.random().toString(36).slice(2, 10)}`,
    });
    cleanupInvoices.push(invoice.id);
    const { sendInvoiceReminder, sendEmailMock } = await importMockedSendInvoice({ ok: true, providerMessageId: "msg-reminder-4" });

    await expect(sendInvoiceReminder(ownerSession(owner), invoice.id)).rejects.toThrow(
      "Kan kun sende en påmindelse, når fakturaens forfaldsdato er overskredet"
    );
    expect(sendEmailMock).not.toHaveBeenCalled();
  });
});
