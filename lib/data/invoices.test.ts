import { describe, it, expect, afterEach } from "vitest";
import { db } from "@/db";
import { invoices, invoiceLineItems } from "@/db/schema";
import { eq } from "drizzle-orm";
import { createTestUser, createTestProject, createTestCustomer, deleteTestUser, deleteTestProject, deleteTestCustomer } from "@/db/test-helpers";
import { listInvoices, getInvoice, markInvoicePaid, voidInvoice } from "./invoices";
import type { AppSession } from "./session";

const cleanupUsers: number[] = [];
const cleanupProjects: number[] = [];
const cleanupCustomers: number[] = [];
const cleanupInvoices: number[] = [];

afterEach(async () => {
  for (const id of cleanupInvoices.splice(0)) {
    await db.delete(invoiceLineItems).where(eq(invoiceLineItems.invoiceId, id));
    await db.delete(invoices).where(eq(invoices.id, id));
  }
  for (const id of cleanupProjects.splice(0)) await deleteTestProject(id);
  for (const id of cleanupCustomers.splice(0)) await deleteTestCustomer(id);
  for (const id of cleanupUsers.splice(0)) await deleteTestUser(id);
});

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
