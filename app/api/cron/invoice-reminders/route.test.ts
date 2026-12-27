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

  it("with a valid Authorization header, sends reminders for due invoices across organizations and returns 200", async () => {
    vi.stubEnv("CRON_SECRET", "secret-123");
    const { invoice } = await setupOverdueInvoice();
    const { GET, sendEmailMock } = await importMockedRoute({ ok: true, providerMessageId: "msg-valid" });

    const response = await GET(
      new Request("http://localhost/api/cron/invoice-reminders", { headers: { authorization: "Bearer secret-123" } })
    );

    expect(response.status).toBe(200);
    expect(sendEmailMock).toHaveBeenCalledTimes(1);

    const [updated] = await db.select().from(invoices).where(eq(invoices.id, invoice.id));
    expect(updated.status).toBe("overdue");
    expect(updated.reminderCount).toBe(1);
    expect(updated.lastReminderAt).not.toBeNull();
  });
});
