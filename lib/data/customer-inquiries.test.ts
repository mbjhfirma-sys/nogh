import { describe, it, expect, afterEach } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { createTestUser, deleteTestUser, createTestCustomer, deleteTestCustomer } from "@/db/test-helpers";
import { customerInquiries, organizations, quotes, quoteLineItems, customerNotes } from "@/db/schema";
import { db } from "@/db";
import {
  listInquiries,
  createInquiry,
  updateInquiryStatus,
  updateInquiryDetails,
  getOverdueFollowUps,
  linkInquiryToCustomer,
  convertInquiryToQuote,
  INQUIRY_NO_CUSTOMER,
  INQUIRY_ALREADY_CONVERTED,
} from "./customer-inquiries";
import { listCustomerNotes } from "./customer-notes";
import { getQuoteDetail } from "./quotes";
import type { AppSession } from "./session";

const cleanupUsers: number[] = [];
const cleanupCustomers: number[] = [];
const cleanupOrgs: number[] = [];
const cleanupInquiries: number[] = [];
const cleanupQuotes: number[] = [];

afterEach(async () => {
  const inquiryIds = cleanupInquiries.splice(0);
  if (inquiryIds.length > 0) {
    await db.delete(customerInquiries).where(inArray(customerInquiries.id, inquiryIds));
  }
  const quoteIds = cleanupQuotes.splice(0);
  if (quoteIds.length > 0) {
    await db.delete(quoteLineItems).where(inArray(quoteLineItems.quoteId, quoteIds));
    await db.delete(quotes).where(inArray(quotes.id, quoteIds));
  }
  for (const id of cleanupCustomers.splice(0)) {
    await db.delete(customerNotes).where(eq(customerNotes.customerId, id));
    await deleteTestCustomer(id);
  }
  for (const id of cleanupUsers.splice(0)) await deleteTestUser(id);
  // Orgs last: users/customers/inquiries above still reference their organization_id.
  for (const id of cleanupOrgs.splice(0)) await db.delete(organizations).where(eq(organizations.id, id));
});

function ownerSession(user: { id: number; organizationId: number }): AppSession {
  return { user: { id: user.id, role: "owner", organizationId: user.organizationId } };
}

describe("customer-inquiries data layer", () => {
  it("creates an inquiry with no customerId at all", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const session: AppSession = { user: { id: owner.id, role: "owner", organizationId: owner.organizationId } };

    const inquiry = await createInquiry(session, {
      subject: "Tilbud på tilbygning",
      contactName: "Jens",
      contactPhone: "12345678",
    });
    cleanupInquiries.push(inquiry.id);

    expect(inquiry.customerId).toBeNull();
  });

  it("creates an inquiry linked to a customer in the same organization and lists it back", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);
    const session = ownerSession(owner);

    const inquiry = await createInquiry(session, { subject: "Køkkenrenovering", customerId: customer.id });
    cleanupInquiries.push(inquiry.id);
    expect(inquiry.customerId).toBe(customer.id);

    const inquiries = await listInquiries(session);
    expect(inquiries.map((i) => i.id)).toContain(inquiry.id);
  });

  it("refuses to create an inquiry linked to another organization's customer", async () => {
    const [orgB] = await db.insert(organizations).values({ name: "Org B (customer-inquiries.test)" }).returning();
    cleanupOrgs.push(orgB.id);

    const ownerA = await createTestUser({ role: "owner" });
    cleanupUsers.push(ownerA.id);
    const sessionA: AppSession = { user: { id: ownerA.id, role: "owner", organizationId: ownerA.organizationId } };

    const ownerB = await createTestUser({ role: "owner", organizationId: orgB.id });
    cleanupUsers.push(ownerB.id);
    const customerB = await createTestCustomer({ organizationId: orgB.id });
    cleanupCustomers.push(customerB.id);

    await expect(createInquiry(sessionA, { subject: "x", customerId: customerB.id })).rejects.toThrow(
      "Customer not found"
    );
  });

  it("updates an inquiry's status", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const session = ownerSession(owner);
    const inquiry = await createInquiry(session, { subject: "Tagreparation" });
    cleanupInquiries.push(inquiry.id);

    const updated = await updateInquiryStatus(session, inquiry.id, "contacted");
    expect(updated.status).toBe("contacted");

    const reloaded = (await listInquiries(session)).find((i) => i.id === inquiry.id);
    expect(reloaded?.status).toBe("contacted");
  });

  it("refuses a carpenter for every inquiry function", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const inquiry = await createInquiry(ownerSession(owner), { subject: "x" });
    cleanupInquiries.push(inquiry.id);

    const carpenter = await createTestUser({ role: "carpenter", organizationId: owner.organizationId });
    cleanupUsers.push(carpenter.id);
    const session: AppSession = {
      user: { id: carpenter.id, role: "carpenter", organizationId: carpenter.organizationId },
    };

    await expect(listInquiries(session)).rejects.toThrow("Not authorized");
    await expect(createInquiry(session, { subject: "x" })).rejects.toThrow("Not authorized");
    await expect(updateInquiryStatus(session, inquiry.id, "contacted")).rejects.toThrow("Not authorized");
    await expect(getOverdueFollowUps(session)).rejects.toThrow("Not authorized");
  });

  it("getOverdueFollowUps returns only this organization's past-due, still-open inquiries", async () => {
    const [orgA] = await db
      .insert(organizations)
      .values({ name: "Org A (customer-inquiries.test overdue)" })
      .returning();
    cleanupOrgs.push(orgA.id);
    const [orgB] = await db
      .insert(organizations)
      .values({ name: "Org B (customer-inquiries.test overdue)" })
      .returning();
    cleanupOrgs.push(orgB.id);

    const owner = await createTestUser({ role: "owner", organizationId: orgA.id });
    cleanupUsers.push(owner.id);
    const session = ownerSession(owner);

    const ownerB = await createTestUser({ role: "owner", organizationId: orgB.id });
    cleanupUsers.push(ownerB.id);
    const sessionB = ownerSession(ownerB);

    const past = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const future = new Date(Date.now() + 24 * 60 * 60 * 1000);

    const overdueOpen = await createInquiry(session, { subject: "Overdue open", followUpAt: past });
    cleanupInquiries.push(overdueOpen.id);

    const overdueClosed = await createInquiry(session, { subject: "Overdue closed", followUpAt: past });
    cleanupInquiries.push(overdueClosed.id);
    await updateInquiryStatus(session, overdueClosed.id, "closed");

    const futureOpen = await createInquiry(session, { subject: "Future open", followUpAt: future });
    cleanupInquiries.push(futureOpen.id);

    const otherOrgOverdue = await createInquiry(sessionB, { subject: "Other org overdue", followUpAt: past });
    cleanupInquiries.push(otherOrgOverdue.id);

    const results = await getOverdueFollowUps(session);
    expect(results.map((r) => r.id)).toEqual([overdueOpen.id]);
  });

  it("stops showing an inquiry as overdue once its followUpAt is cleared, and only clears it when asked", async () => {
    const [org] = await db.insert(organizations).values({ name: "Org (customer-inquiries.test clearing)" }).returning();
    cleanupOrgs.push(org.id);
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    cleanupUsers.push(owner.id);
    const session = ownerSession(owner);
    const inquiry = await createInquiry(session, { subject: "Overskredet", followUpAt: new Date(Date.now() - 86_400_000) });
    cleanupInquiries.push(inquiry.id);

    await updateInquiryStatus(session, inquiry.id, "contacted");
    expect((await getOverdueFollowUps(session)).map((i) => i.id)).toEqual([inquiry.id]);

    const updated = await updateInquiryStatus(session, inquiry.id, "contacted", { followUpAt: null });
    expect(updated.followUpAt).toBeNull();
    expect(await getOverdueFollowUps(session)).toEqual([]);
  });

  it("lists inquiries newest first, regardless of later edits", async () => {
    const [org] = await db.insert(organizations).values({ name: "Org (customer-inquiries.test ordering)" }).returning();
    cleanupOrgs.push(org.id);
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    cleanupUsers.push(owner.id);
    const session = ownerSession(owner);
    const ids: number[] = [];
    for (const subject of ["Første", "Anden", "Tredje"]) {
      const inquiry = await createInquiry(session, { subject });
      cleanupInquiries.push(inquiry.id);
      ids.unshift(inquiry.id);
    }
    await updateInquiryStatus(session, ids[1], "contacted");
    expect((await listInquiries(session)).map((i) => i.id)).toEqual(ids);
  });

  it("createInquiry accepts the new pipeline fields", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const session = ownerSession(owner);

    const inquiry = await createInquiry(session, {
      subject: "Nyt tag",
      winProbabilityPercent: 60,
      expectedValueDkk: 85000,
      priority: "high",
      expectedCloseDate: "2027-03-01",
    });
    cleanupInquiries.push(inquiry.id);

    expect(inquiry.winProbabilityPercent).toBe(60);
    expect(inquiry.expectedValueDkk).toBe(85000);
    expect(inquiry.priority).toBe("high");
    expect(inquiry.expectedCloseDate).toBe("2027-03-01");
  });

  it("updateInquiryDetails updates only the pipeline fields, leaving status untouched", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const session = ownerSession(owner);
    const inquiry = await createInquiry(session, { subject: "Nyt tag" });
    cleanupInquiries.push(inquiry.id);

    const updated = await updateInquiryDetails(session, inquiry.id, { priority: "medium" });
    expect(updated.priority).toBe("medium");
    expect(updated.status).toBe("new");
  });

  it("an inquiry can be set to the new quoted status", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const session = ownerSession(owner);
    const inquiry = await createInquiry(session, { subject: "Nyt tag" });
    cleanupInquiries.push(inquiry.id);

    const updated = await updateInquiryStatus(session, inquiry.id, "quoted");
    expect(updated.status).toBe("quoted");
  });

  it("getOverdueFollowUps still flags an overdue quoted inquiry", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const session = ownerSession(owner);
    const past = new Date(Date.now() - 86_400_000);
    const inquiry = await createInquiry(session, { subject: "Nyt tag", followUpAt: past });
    cleanupInquiries.push(inquiry.id);

    await updateInquiryStatus(session, inquiry.id, "quoted", { followUpAt: past });
    const overdue = await getOverdueFollowUps(session);
    expect(overdue.map((i) => i.id)).toContain(inquiry.id);
  });

  it("linkInquiryToCustomer attaches an existing customer", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const session = ownerSession(owner);
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);
    const inquiry = await createInquiry(session, { subject: "Nyt tag" });
    cleanupInquiries.push(inquiry.id);

    const updated = await linkInquiryToCustomer(session, inquiry.id, customer.id);
    expect(updated.customerId).toBe(customer.id);
  });

  it("linkInquiryToCustomer rejects a customer from another organization", async () => {
    const [orgB] = await db.insert(organizations).values({ name: "Org B (link test)" }).returning();
    cleanupOrgs.push(orgB.id);
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const session = ownerSession(owner);
    const otherOrgCustomer = await createTestCustomer({ organizationId: orgB.id });
    cleanupCustomers.push(otherOrgCustomer.id);
    const inquiry = await createInquiry(session, { subject: "Nyt tag" });
    cleanupInquiries.push(inquiry.id);

    await expect(linkInquiryToCustomer(session, inquiry.id, otherOrgCustomer.id)).rejects.toThrow(
      "Customer not found"
    );
  });

  it("convertInquiryToQuote throws when no customer is linked", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const session = ownerSession(owner);
    const inquiry = await createInquiry(session, { subject: "Nyt tag" });
    cleanupInquiries.push(inquiry.id);

    await expect(convertInquiryToQuote(session, inquiry.id)).rejects.toThrow(INQUIRY_NO_CUSTOMER);
  });

  it("convertInquiryToQuote creates a draft quote, a customer note, and marks the inquiry converted", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const session = ownerSession(owner);
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);
    const inquiry = await createInquiry(session, {
      subject: "Nyt tag",
      description: "Kunden vil have et nyt tegltag inden efteråret",
    });
    cleanupInquiries.push(inquiry.id);

    await linkInquiryToCustomer(session, inquiry.id, customer.id);
    const { quoteId } = await convertInquiryToQuote(session, inquiry.id);
    cleanupQuotes.push(quoteId);

    const quote = await getQuoteDetail(session, quoteId);
    expect(quote.customerId).toBe(customer.id);
    expect(quote.title).toBe("Nyt tag");
    expect(quote.status).toBe("draft");

    const updatedInquiry = (await listInquiries(session)).find((i) => i.id === inquiry.id)!;
    expect(updatedInquiry.status).toBe("converted");
    expect(updatedInquiry.convertedQuoteId).toBe(quoteId);

    const notes = await listCustomerNotes(session, customer.id);
    expect(notes.some((n) => n.body === "Kunden vil have et nyt tegltag inden efteråret")).toBe(true);
  });

  it("convertInquiryToQuote on an already-converted inquiry throws", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const session = ownerSession(owner);
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);
    const inquiry = await createInquiry(session, { subject: "Nyt tag" });
    cleanupInquiries.push(inquiry.id);

    await linkInquiryToCustomer(session, inquiry.id, customer.id);
    const { quoteId } = await convertInquiryToQuote(session, inquiry.id);
    cleanupQuotes.push(quoteId);

    await expect(convertInquiryToQuote(session, inquiry.id)).rejects.toThrow(INQUIRY_ALREADY_CONVERTED);
  });
});
