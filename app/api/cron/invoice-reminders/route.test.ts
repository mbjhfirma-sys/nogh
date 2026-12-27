import { randomUUID } from "node:crypto";
import { describe, it, expect, vi, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { organizations, customers, invoices, invoiceLineItems, customerCommunications } from "@/db/schema";
import { createTestUser, deleteTestUser, createTestCustomer, deleteTestCustomer } from "@/db/test-helpers";
import { copenhagenDateString } from "@/lib/time";
import { addDays } from "@/lib/calendar-week";

const cleanupUsers: number[] = [];
const cleanupCustomers: number[] = [];
const cleanupInvoices: number[] = [];
const cleanupOrgs: number[] = [];

afterEach(async () => {
  vi.unstubAllEnvs();
  for (const id of cleanupInvoices.splice(0)) {
    await db.delete(invoiceLineItems).where(eq(invoiceLineItems.invoiceId, id));
    await db.delete(invoices).where(eq(invoices.id, id));
  }
  for (const id of cleanupCustomers.splice(0)) {
    await db.delete(customerCommunications).where(eq(customerCommunications.customerId, id));
    await deleteTestCustomer(id);
  }
  for (const id of cleanupUsers.splice(0)) await deleteTestUser(id);
  for (const id of cleanupOrgs.splice(0)) await db.delete(organizations).where(eq(organizations.id, id));
});

/** Same vi.resetModules()+vi.doMock pattern as lib/data/invoices.test.ts's
 * own importMockedSendInvoice - the route imports lib/data/invoices, which
 * imports lib/email's sendEmail, so a real unconfigured Resend call must be
 * intercepted before the route module is loaded. */
async function importMockedRoute(result: { ok: true; providerMessageId: string } | { ok: false; error: string }) {
  vi.resetModules();
  const sendEmailMock = vi.fn().mockImplementation(async () => result);
  vi.doMock("@/lib/email", () => ({ sendEmail: sendEmailMock }));
  const mod = await import("./route");
  return { GET: mod.GET, sendEmailMock };
}

async function setupOverdueInvoice() {
  const [org] = await db.insert(organizations).values({ name: `Cron Test Org ${randomUUID()}` }).returning();
  cleanupOrgs.push(org.id);
  const owner = await createTestUser({ role: "owner", organizationId: org.id });
  cleanupUsers.push(owner.id);
  const customer = await createTestCustomer({ organizationId: org.id });
  cleanupCustomers.push(customer.id);
  await db.update(customers).set({ email: `kunde-${randomUUID()}@example.dk` }).where(eq(customers.id, customer.id));

  const today = copenhagenDateString(new Date());
  const [invoice] = await db
    .insert(invoices)
    .values({
      organizationId: org.id,
      customerId: customer.id,
      invoiceNumber: `F-2026-${Math.floor(Math.random() * 100000)}`,
      status: "sent",
      dueAt: addDays(today, -7),
      accessToken: `cron-test-token-${randomUUID()}`,
    })
    .returning();
  cleanupInvoices.push(invoice.id);

  return { org, owner, customer, invoice };
}

/** Just an org + its one owner - enough for the route's own real
 * organizations/users lookups to find a session to build, without an
 * invoice row at all (the "valid header" test below mocks lib/data/invoices
 * entirely, so it never reads or writes real invoice rows). */
async function setupOrgWithOwner() {
  const [org] = await db.insert(organizations).values({ name: `Cron Test Org ${randomUUID()}` }).returning();
  cleanupOrgs.push(org.id);
  const owner = await createTestUser({ role: "owner", organizationId: org.id });
  cleanupUsers.push(owner.id);
  return { org, owner };
}

type FakeSession = { user: { id: number; role: "owner" | "carpenter"; organizationId: number } };

/** Mocks the whole lib/data/invoices module (not just lib/email) - the
 * route's GET sweeps *every* organization in the database, so letting it
 * call the real getInvoicesNeedingReminder/sendInvoiceReminder here would
 * read and write real rows for every tenant in this shared dev database,
 * including org 8821's demo/manual-testing dataset - the exact
 * blanket-table-touch hazard CLAUDE.md already documents for a different
 * table. The route's own auth gate, per-org iteration and per-invoice
 * try/catch are this file's job to test; the actual threshold/escalation
 * logic is already fully covered by lib/data/invoices.test.ts's direct unit
 * tests against its own disposable fixtures. */
async function importRouteWithMockedInvoices(dueByOrgId: Map<number, { id: number }[]>, sendInvoiceReminderMock: ReturnType<typeof vi.fn>) {
  vi.resetModules();
  const getInvoicesNeedingReminderMock = vi.fn(async (session: FakeSession) => dueByOrgId.get(session.user.organizationId) ?? []);
  vi.doMock("@/lib/data/invoices", () => ({
    getInvoicesNeedingReminder: getInvoicesNeedingReminderMock,
    sendInvoiceReminder: sendInvoiceReminderMock,
  }));
  const mod = await import("./route");
  return { GET: mod.GET, getInvoicesNeedingReminderMock };
}

describe("GET /api/cron/invoice-reminders", () => {
  it("returns 401 and sends nothing when the Authorization header is missing or wrong", async () => {
    vi.stubEnv("CRON_SECRET", "secret-123");
    const { invoice } = await setupOverdueInvoice();
    const { GET, sendEmailMock } = await importMockedRoute({ ok: true, providerMessageId: "msg-missing" });

    const missing = await GET(new Request("http://localhost/api/cron/invoice-reminders"));
    expect(missing.status).toBe(401);

    const wrong = await GET(
      new Request("http://localhost/api/cron/invoice-reminders", { headers: { authorization: "Bearer wrong-secret" } })
    );
    expect(wrong.status).toBe(401);
    expect(sendEmailMock).not.toHaveBeenCalled();

    const [unchanged] = await db.select().from(invoices).where(eq(invoices.id, invoice.id));
    expect(unchanged.status).toBe("sent");
    expect(unchanged.reminderCount).toBe(0);
  });

  it("with a valid Authorization header, calls getInvoicesNeedingReminder/sendInvoiceReminder for this organization and returns 200", async () => {
    vi.stubEnv("CRON_SECRET", "secret-123");
    const { org } = await setupOrgWithOwner();

    // Two "due" invoices for this org (ids are fake - getInvoicesNeedingReminder
    // itself is mocked, see importRouteWithMockedInvoices above), the first of
    // which fails to send - the per-invoice try/catch must still attempt the
    // second rather than aborting the whole org's loop.
    const sendInvoiceReminderMock = vi.fn().mockRejectedValueOnce(new Error("boom")).mockResolvedValueOnce({});
    const { GET, getInvoicesNeedingReminderMock } = await importRouteWithMockedInvoices(
      new Map([[org.id, [{ id: 999001 }, { id: 999002 }]]]),
      sendInvoiceReminderMock
    );

    const response = await GET(
      new Request("http://localhost/api/cron/invoice-reminders", { headers: { authorization: "Bearer secret-123" } })
    );

    expect(response.status).toBe(200);
    // Iterated this organization specifically, among whatever other real
    // organizations exist in the shared dev database.
    expect(getInvoicesNeedingReminderMock.mock.calls.some(([session]: [FakeSession]) => session.user.organizationId === org.id)).toBe(true);
    expect(sendInvoiceReminderMock).toHaveBeenCalledTimes(2);
    expect(sendInvoiceReminderMock).toHaveBeenNthCalledWith(1, expect.objectContaining({ user: expect.objectContaining({ organizationId: org.id }) }), 999001);
    expect(sendInvoiceReminderMock).toHaveBeenNthCalledWith(2, expect.objectContaining({ user: expect.objectContaining({ organizationId: org.id }) }), 999002);
  });
});
