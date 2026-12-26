import { describe, it, expect, afterEach } from "vitest";
import { db } from "@/db";
import { invoices, invoiceLineItems, quotes, quoteLineItems } from "@/db/schema";
import { eq } from "drizzle-orm";
import { createTestUser, createTestProject, createTestCustomer, deleteTestUser, deleteTestProject, deleteTestCustomer } from "@/db/test-helpers";
import { listInvoices, getInvoice, markInvoicePaid, voidInvoice, generateInvoiceFromQuote } from "./invoices";
import type { AppSession } from "./session";

const cleanupUsers: number[] = [];
const cleanupProjects: number[] = [];
const cleanupCustomers: number[] = [];
const cleanupInvoices: number[] = [];
const cleanupQuotes: number[] = [];

afterEach(async () => {
  for (const id of cleanupInvoices.splice(0)) {
    await db.delete(invoiceLineItems).where(eq(invoiceLineItems.invoiceId, id));
    await db.delete(invoices).where(eq(invoices.id, id));
  }
  for (const id of cleanupQuotes.splice(0)) {
    await db.delete(quoteLineItems).where(eq(quoteLineItems.quoteId, id));
    await db.delete(quotes).where(eq(quotes.id, id));
  }
  for (const id of cleanupProjects.splice(0)) await deleteTestProject(id);
  for (const id of cleanupCustomers.splice(0)) await deleteTestCustomer(id);
  for (const id of cleanupUsers.splice(0)) await deleteTestUser(id);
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
