import { describe, it, expect } from "vitest";
import { buildInvoiceListRows } from "./invoice-list-rows";
import type { Invoice, InvoiceLineItem } from "@/lib/data/invoices";

function makeInvoice(overrides: Partial<Invoice> = {}): Invoice {
  return {
    id: 1,
    organizationId: 1,
    customerId: 10,
    projectId: null,
    quoteId: null,
    invoiceNumber: "F-2026-0001",
    status: "draft",
    issuedAt: null,
    dueAt: null,
    paidAt: null,
    accessToken: null,
    viewCount: 0,
    lastViewedAt: null,
    lastReminderAt: null,
    reminderCount: 0,
    externalAccountingId: null,
    createdAt: new Date("2026-01-01T00:00:00"),
    ...overrides,
  };
}

function makeLineItem(overrides: Partial<InvoiceLineItem> = {}): InvoiceLineItem {
  return {
    id: 1,
    organizationId: 1,
    invoiceId: 1,
    position: 1,
    description: "Arbejde",
    quantity: 1,
    costPricePerUnit: 500,
    sellPricePerUnit: 1000,
    sourceHoursEntryId: null,
    sourceMaterialId: null,
    createdAt: new Date("2026-01-01T00:00:00"),
    ...overrides,
  };
}

describe("buildInvoiceListRows", () => {
  it("sums line items at 25% VAT, with no discount concept (unlike quotes)", () => {
    const invoice = makeInvoice({ id: 1 });
    const lineItems = [makeLineItem({ invoiceId: 1, quantity: 2, sellPricePerUnit: 1000 })];

    const rows = buildInvoiceListRows([invoice], new Map([[10, "Hansen Tømrer ApS"]]), new Map([[1, lineItems]]), "2026-06-01");

    // sellTotal = 2000, 25% moms = 500, totalInclVat = 2500.
    expect(rows[0].totalInclVat).toBe(2500);
  });

  it("resolves the customer name from the id->name map, falling back when unknown", () => {
    const invoice = makeInvoice({ id: 1, customerId: 10 });
    const rowsKnown = buildInvoiceListRows([invoice], new Map([[10, "Hansen Tømrer ApS"]]), new Map([[1, []]]), "2026-06-01");
    expect(rowsKnown[0].customerName).toBe("Hansen Tømrer ApS");

    const rowsUnknown = buildInvoiceListRows([invoice], new Map(), new Map([[1, []]]), "2026-06-01");
    expect(rowsUnknown[0].customerName).toBe("Ukendt kunde");
  });

  it("treats an invoice with no line items as a zero total", () => {
    const invoice = makeInvoice({ id: 1 });
    const rows = buildInvoiceListRows([invoice], new Map([[10, "Hansen Tømrer ApS"]]), new Map(), "2026-06-01");
    expect(rows[0].totalInclVat).toBe(0);
  });

  it("computes daysOverdue from dueAt vs. today for a sent invoice past its due date", () => {
    const invoice = makeInvoice({ id: 1, status: "sent", dueAt: "2026-05-20" });
    const rows = buildInvoiceListRows([invoice], new Map(), new Map(), "2026-06-01");
    expect(rows[0].daysOverdue).toBe(12);
  });

  it("returns null daysOverdue for a sent invoice not yet past its due date", () => {
    const invoice = makeInvoice({ id: 1, status: "sent", dueAt: "2026-06-10" });
    const rows = buildInvoiceListRows([invoice], new Map(), new Map(), "2026-06-01");
    expect(rows[0].daysOverdue).toBeNull();
  });

  it("returns null daysOverdue for a paid invoice even if its due date has passed", () => {
    const invoice = makeInvoice({ id: 1, status: "paid", dueAt: "2026-05-20", paidAt: new Date("2026-05-25") });
    const rows = buildInvoiceListRows([invoice], new Map(), new Map(), "2026-06-01");
    expect(rows[0].daysOverdue).toBeNull();
  });

  it("returns null daysOverdue for a void invoice even if its due date has passed", () => {
    const invoice = makeInvoice({ id: 1, status: "void", dueAt: "2026-05-20" });
    const rows = buildInvoiceListRows([invoice], new Map(), new Map(), "2026-06-01");
    expect(rows[0].daysOverdue).toBeNull();
  });

  it("returns null daysOverdue for a draft invoice with no dueAt yet", () => {
    const invoice = makeInvoice({ id: 1, status: "draft", dueAt: null });
    const rows = buildInvoiceListRows([invoice], new Map(), new Map(), "2026-06-01");
    expect(rows[0].daysOverdue).toBeNull();
  });
});
