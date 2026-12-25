import { randomUUID } from "node:crypto";
import { describe, it, expect, vi, afterEach } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { createTestUser, deleteTestUser, createTestCustomer, deleteTestCustomer } from "@/db/test-helpers";
import { customerCommunications, organizations } from "@/db/schema";
import { db } from "@/db";
import {
  listCommunicationsForCustomer,
  logManualCommunication,
  sendEmailToCustomer,
  sendSmsToCustomer,
} from "./customer-communications";
import type { AppSession } from "./session";

const cleanupUsers: number[] = [];
const cleanupCustomers: number[] = [];
const cleanupOrgs: number[] = [];

afterEach(async () => {
  const customerIds = cleanupCustomers.splice(0);
  // customer_communications has no cleanup in deleteTestCustomer, so remove
  // the communications created under these customers first (scoped to this
  // test's customers only), mirroring customer-notes.test.ts's own pattern.
  if (customerIds.length > 0) {
    await db.delete(customerCommunications).where(inArray(customerCommunications.customerId, customerIds));
  }
  for (const id of customerIds) await deleteTestCustomer(id);
  for (const id of cleanupUsers.splice(0)) await deleteTestUser(id);
  // Orgs last: users/customers above still reference their organization_id.
  for (const id of cleanupOrgs.splice(0)) await db.delete(organizations).where(eq(organizations.id, id));

  vi.unstubAllEnvs();
  vi.doUnmock("@/lib/email");
  vi.doUnmock("@/lib/sms");
});

function ownerSession(user: { id: number; organizationId: number }): AppSession {
  return { user: { id: user.id, role: "owner", organizationId: user.organizationId } };
}

describe("customer-communications data layer", () => {
  it("logs a manual communication and lists it back for the customer, newest first", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);
    const session = ownerSession(owner);

    const first = await logManualCommunication(session, customer.id, { body: "Ringede kunden op" });
    const second = await logManualCommunication(session, customer.id, {
      subject: "Opfølgning",
      body: "Sendte tilbud",
    });

    expect(first.channel).toBe("manual");
    expect(first.status).toBe("logged");
    expect(first.providerMessageId).toBeNull();
    expect(first.sentByUserId).toBe(owner.id);
    expect(first.subject).toBeNull();
    expect(second.subject).toBe("Opfølgning");

    const list = await listCommunicationsForCustomer(session, customer.id);
    expect(list.map((c) => c.id)).toEqual([second.id, first.id]);
  });

  it("refuses a carpenter for every communication function", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);
    const carpenter = await createTestUser({ role: "carpenter", organizationId: owner.organizationId });
    cleanupUsers.push(carpenter.id);
    const session: AppSession = {
      user: { id: carpenter.id, role: "carpenter", organizationId: carpenter.organizationId },
    };

    await expect(listCommunicationsForCustomer(session, customer.id)).rejects.toThrow("Not authorized");
    await expect(logManualCommunication(session, customer.id, { body: "x" })).rejects.toThrow("Not authorized");
    await expect(
      sendEmailToCustomer(session, customer.id, { to: "a@b.dk", subject: "x", body: "y" })
    ).rejects.toThrow("Not authorized");
    await expect(sendSmsToCustomer(session, customer.id, { to: "12345678", body: "y" })).rejects.toThrow(
      "Not authorized"
    );
  });

  it("refuses to read or write communications for another organization's customer", async () => {
    const [orgB] = await db
      .insert(organizations)
      .values({ name: "Org B (customer-communications.test)" })
      .returning();
    cleanupOrgs.push(orgB.id);

    const ownerA = await createTestUser({ role: "owner" });
    cleanupUsers.push(ownerA.id);
    const sessionA = ownerSession(ownerA);

    const ownerB = await createTestUser({ role: "owner", organizationId: orgB.id });
    cleanupUsers.push(ownerB.id);
    const customerB = await createTestCustomer({ organizationId: orgB.id });
    cleanupCustomers.push(customerB.id);

    await expect(listCommunicationsForCustomer(sessionA, customerB.id)).rejects.toThrow("Customer not found");
    await expect(logManualCommunication(sessionA, customerB.id, { body: "x" })).rejects.toThrow("Customer not found");
    await expect(
      sendEmailToCustomer(sessionA, customerB.id, { to: "a@b.dk", subject: "x", body: "y" })
    ).rejects.toThrow("Customer not found");
    await expect(sendSmsToCustomer(sessionA, customerB.id, { to: "12345678", body: "y" })).rejects.toThrow(
      "Customer not found"
    );
  });

  it("sendEmailToCustomer throws a Danish error and writes no row when Resend isn't configured", async () => {
    vi.resetModules();
    vi.stubEnv("RESEND_API_KEY", "");
    const { sendEmailToCustomer } = await import("./customer-communications");
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const session: AppSession = { user: { id: owner.id, role: "owner", organizationId: owner.organizationId } };
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);

    await expect(
      sendEmailToCustomer(session, customer.id, { to: "kunde@example.com", subject: "Hej", body: "Test" })
    ).rejects.toThrow("E-mail-afsendelse er ikke konfigureret endnu");

    const rows = await db
      .select()
      .from(customerCommunications)
      .where(eq(customerCommunications.customerId, customer.id));
    expect(rows).toHaveLength(0);
  });

  it("sendSmsToCustomer throws a Danish error and writes no row when GatewayAPI isn't configured", async () => {
    vi.resetModules();
    vi.stubEnv("GATEWAYAPI_API_TOKEN", "");
    const { sendSmsToCustomer } = await import("./customer-communications");
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const session: AppSession = { user: { id: owner.id, role: "owner", organizationId: owner.organizationId } };
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);

    await expect(sendSmsToCustomer(session, customer.id, { to: "12345678", body: "Test" })).rejects.toThrow(
      "SMS-afsendelse er ikke konfigureret endnu"
    );

    const rows = await db
      .select()
      .from(customerCommunications)
      .where(eq(customerCommunications.customerId, customer.id));
    expect(rows).toHaveLength(0);
  });

  it("logManualCommunication never calls a provider and always logs with status 'logged'", async () => {
    vi.resetModules();
    const sendEmailMock = vi.fn();
    const sendSmsMock = vi.fn();
    vi.doMock("@/lib/email", () => ({ sendEmail: sendEmailMock }));
    vi.doMock("@/lib/sms", () => ({ sendSms: sendSmsMock }));
    const { logManualCommunication } = await import("./customer-communications");

    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const session: AppSession = { user: { id: owner.id, role: "owner", organizationId: owner.organizationId } };
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);

    const result = await logManualCommunication(session, customer.id, { body: "Ringede kunden op" });

    expect(sendEmailMock).not.toHaveBeenCalled();
    expect(sendSmsMock).not.toHaveBeenCalled();
    expect(result.channel).toBe("manual");
    expect(result.status).toBe("logged");
    expect(result.providerMessageId).toBeNull();
  });

  it("sendEmailToCustomer sends via the provider and logs a sent row with its message id", async () => {
    vi.resetModules();
    const providerMessageId = `email-${randomUUID()}`;
    const sendEmailMock = vi.fn().mockResolvedValue({ ok: true, providerMessageId });
    vi.doMock("@/lib/email", () => ({ sendEmail: sendEmailMock }));
    const { sendEmailToCustomer } = await import("./customer-communications");

    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const session: AppSession = { user: { id: owner.id, role: "owner", organizationId: owner.organizationId } };
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);

    const result = await sendEmailToCustomer(session, customer.id, {
      to: "kunde@example.com",
      subject: "Hej",
      body: "Tekst",
    });

    expect(sendEmailMock).toHaveBeenCalledWith("kunde@example.com", "Hej", "Tekst");
    expect(result.channel).toBe("email");
    expect(result.subject).toBe("Hej");
    expect(result.status).toBe("sent");
    expect(result.providerMessageId).toBe(providerMessageId);
  });

  it("sendSmsToCustomer normalizes an 8-digit Danish domestic number, sends, and logs a sent row", async () => {
    vi.resetModules();
    const providerMessageId = `sms-${randomUUID()}`;
    const sendSmsMock = vi.fn().mockResolvedValue({ ok: true, providerMessageId });
    vi.doMock("@/lib/sms", () => ({ sendSms: sendSmsMock }));
    const { sendSmsToCustomer } = await import("./customer-communications");

    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const session: AppSession = { user: { id: owner.id, role: "owner", organizationId: owner.organizationId } };
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);

    const result = await sendSmsToCustomer(session, customer.id, { to: "12345678", body: "Hej kunde" });

    expect(sendSmsMock).toHaveBeenCalledWith("4512345678", "Hej kunde");
    expect(result.channel).toBe("sms");
    expect(result.subject).toBeNull();
    expect(result.status).toBe("sent");
    expect(result.providerMessageId).toBe(providerMessageId);
  });

  it("surfaces a provider's send failure as such, not as missing configuration, and writes no row", async () => {
    vi.resetModules();
    vi.doMock("@/lib/email", () => ({ sendEmail: vi.fn().mockResolvedValue({ ok: false, error: "E-mail fejlede" }) }));
    vi.doMock("@/lib/sms", () => ({ sendSms: vi.fn().mockResolvedValue({ ok: false, error: "SMS fejlede" }) }));
    const { sendEmailToCustomer, sendSmsToCustomer } = await import("./customer-communications");

    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);

    await expect(
      sendEmailToCustomer(ownerSession(owner), customer.id, { to: "kunde@example.com", subject: "Hej", body: "Test" })
    ).rejects.toThrow("E-mail fejlede");
    await expect(
      sendSmsToCustomer(ownerSession(owner), customer.id, { to: "12345678", body: "Test" })
    ).rejects.toThrow("SMS fejlede");

    const rows = await db
      .select()
      .from(customerCommunications)
      .where(eq(customerCommunications.customerId, customer.id));
    expect(rows).toHaveLength(0);
  });
});
