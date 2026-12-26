// Backstop for the whole organizations migration (Tasks 1-12): seeds two
// fully independent organizations directly via db - never through lib/data,
// so the fixture itself can't share the bug it's checking for - then asserts
// organization A's owner session can never read or write organization B's
// rows through any lib/data function. Individual task test files already
// cover their own file in detail; this suite is deliberately broad instead,
// one assertion per file's primary owner-wide function, so a filter any
// single task missed still gets caught here.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import {
  organizations,
  users,
  projects,
  projectAssignments,
  timeEntries,
  extraWorkCases,
  materialRequests,
  messages,
  externalContacts,
  scheduleEntries,
  tasks,
  customers,
  customerContacts,
  customerAddresses,
  customerNotes,
  customerInquiries,
  customerCommunications,
  quotes,
  quoteLineItems,
} from "@/db/schema";
import { createTestUser, createTestProject, deleteTestUser, deleteTestProject, deleteAllAssignmentsForProject } from "@/db/test-helpers";
import type { AppSession } from "./session";

import { getActiveProjectsWithProgress } from "./dashboard";
import { listProjects, createProject, updateProject } from "./projects";
import { listCarpenters } from "./users";
import { listMaterialRequests } from "./materials";
import { listAllOpenExtraWorkCases } from "./extra-work";
import { listConversationsForOwner } from "./messages";
import { listExternalContacts } from "./external-contacts";
import { getTodayTeamStatus } from "./time-entries";
import { moveScheduleEntry } from "./schedule";
import { reorderTasks } from "./tasks";
import { listCustomers, getCustomerDetail, createCustomerContact, createCustomerAddress } from "./customers";
import { createCustomerNote } from "./customer-notes";
import { listInquiries } from "./customer-inquiries";
import { POST as postResendWebhook } from "@/app/api/webhooks/resend/route";
import {
  listQuotes,
  getQuoteDetail,
  createQuote,
  updateQuoteDraft,
  sendQuote,
  sendQuoteFollowUp,
  createNewVersion,
  duplicateQuote,
  getQuoteByToken,
  acceptQuoteByToken,
  rejectQuoteByToken,
} from "./quotes";

function sessionFor(user: { id: number; organizationId: number }): AppSession {
  return { user: { id: user.id, role: "owner", organizationId: user.organizationId } };
}

type OrgFixtures = Awaited<ReturnType<typeof seedOrg>>;

async function seedOrg(label: "A" | "B") {
  const [org] = await db.insert(organizations).values({ name: `Cross-Tenant Org ${label}` }).returning();
  const owner = await createTestUser({ role: "owner", organizationId: org.id, name: `Org ${label} Owner` });
  const carpenter1 = await createTestUser({ role: "carpenter", organizationId: org.id, name: `Org ${label} Carpenter 1` });
  const carpenter2 = await createTestUser({ role: "carpenter", organizationId: org.id, name: `Org ${label} Carpenter 2` });
  const project = await createTestProject({ organizationId: org.id, name: `Org ${label} Project`, status: "active" });
  await db.insert(projectAssignments).values([
    { organizationId: org.id, projectId: project.id, userId: carpenter1.id },
    { organizationId: org.id, projectId: project.id, userId: carpenter2.id },
  ]);

  const [entry] = await db
    .insert(timeEntries)
    .values({
      organizationId: org.id,
      userId: carpenter1.id,
      projectId: project.id,
      type: "work",
      startedAt: new Date("2026-09-08T07:00:00Z"),
      endedAt: new Date("2026-09-08T15:00:00Z"),
    })
    .returning();

  const [extraWorkCase] = await db
    .insert(extraWorkCases)
    .values({ organizationId: org.id, projectId: project.id, title: `Org ${label} Extra Work`, createdBy: owner.id })
    .returning();

  const [materialRequest] = await db
    .insert(materialRequests)
    .values({
      organizationId: org.id,
      projectId: project.id,
      requestedBy: carpenter1.id,
      item: `Org ${label} material`,
      quantity: "10 stk",
    })
    .returning();

  const [message] = await db
    .insert(messages)
    .values({ organizationId: org.id, type: "direct", senderUserId: carpenter1.id, recipientUserId: owner.id, body: `Org ${label} message` })
    .returning();

  const [externalContact] = await db
    .insert(externalContacts)
    .values({ organizationId: org.id, name: `Org ${label} Contact` })
    .returning();

  const [scheduleEntry] = await db
    .insert(scheduleEntries)
    .values({ organizationId: org.id, projectId: project.id, userId: carpenter1.id, date: "2026-09-08", startTime: "07:00", endTime: "15:00" })
    .returning();

  const [task] = await db
    .insert(tasks)
    .values({ organizationId: org.id, projectId: project.id, title: `Org ${label} Task` })
    .returning();

  const [customer] = await db
    .insert(customers)
    .values({ organizationId: org.id, type: "business", name: `Org ${label} Customer` })
    .returning();

  const [contact] = await db
    .insert(customerContacts)
    .values({ organizationId: org.id, customerId: customer.id, name: `Org ${label} Contact Person` })
    .returning();

  const [address] = await db
    .insert(customerAddresses)
    .values({ organizationId: org.id, customerId: customer.id, address: `Org ${label} Customer Address 1` })
    .returning();

  const [note] = await db
    .insert(customerNotes)
    .values({ organizationId: org.id, customerId: customer.id, userId: owner.id, body: `Org ${label} customer note` })
    .returning();

  const [inquiry] = await db
    .insert(customerInquiries)
    .values({ organizationId: org.id, customerId: customer.id, subject: `Org ${label} inquiry` })
    .returning();

  const [communication] = await db
    .insert(customerCommunications)
    .values({
      organizationId: org.id,
      customerId: customer.id,
      channel: "email",
      body: `Org ${label} communication`,
      sentByUserId: owner.id,
      providerMessageId: `cross-tenant-${label}-${org.id}`,
      status: "sent",
    })
    .returning();

  const [quote] = await db
    .insert(quotes)
    .values({
      organizationId: org.id,
      customerId: customer.id,
      quoteNumber: `Q-${label}-1`,
      title: `Org ${label} Quote`,
      status: "sent",
      accessToken: `cross-tenant-token-${label}-${org.id}`,
    })
    .returning();

  const [lineItem] = await db
    .insert(quoteLineItems)
    .values({
      organizationId: org.id,
      quoteId: quote.id,
      position: 0,
      description: `Org ${label} quote line item`,
      quantity: 1,
      costPricePerUnit: 100,
      sellPricePerUnit: 150,
    })
    .returning();

  return {
    org,
    owner,
    carpenter1,
    carpenter2,
    project,
    entry,
    extraWorkCase,
    materialRequest,
    message,
    externalContact,
    scheduleEntry,
    task,
    customer,
    contact,
    address,
    note,
    inquiry,
    communication,
    quote,
    lineItem,
  };
}

async function teardownOrg(fx: OrgFixtures) {
  await db.delete(quoteLineItems).where(eq(quoteLineItems.id, fx.lineItem.id));
  await db.delete(quotes).where(eq(quotes.id, fx.quote.id));
  await db.delete(customerCommunications).where(eq(customerCommunications.id, fx.communication.id));
  await db.delete(customerInquiries).where(eq(customerInquiries.id, fx.inquiry.id));
  await db.delete(customerNotes).where(eq(customerNotes.id, fx.note.id));
  await db.delete(customerAddresses).where(eq(customerAddresses.id, fx.address.id));
  await db.delete(customerContacts).where(eq(customerContacts.id, fx.contact.id));
  await db.delete(customers).where(eq(customers.id, fx.customer.id));
  await db.delete(timeEntries).where(eq(timeEntries.id, fx.entry.id));
  await db.delete(materialRequests).where(eq(materialRequests.id, fx.materialRequest.id));
  await db.delete(extraWorkCases).where(eq(extraWorkCases.id, fx.extraWorkCase.id));
  await db.delete(tasks).where(eq(tasks.id, fx.task.id));
  await db.delete(scheduleEntries).where(eq(scheduleEntries.id, fx.scheduleEntry.id));
  await db.delete(messages).where(eq(messages.id, fx.message.id));
  await db.delete(externalContacts).where(eq(externalContacts.id, fx.externalContact.id));
  await deleteAllAssignmentsForProject(fx.project.id);
  await deleteTestProject(fx.project.id);
  await deleteTestUser(fx.owner.id);
  await deleteTestUser(fx.carpenter1.id);
  await deleteTestUser(fx.carpenter2.id);
  await db.delete(organizations).where(eq(organizations.id, fx.org.id));
}

describe("cross-tenant isolation", () => {
  let orgA: OrgFixtures;
  let orgB: OrgFixtures;

  beforeAll(async () => {
    orgA = await seedOrg("A");
    orgB = await seedOrg("B");
  });

  afterAll(async () => {
    await teardownOrg(orgA);
    await teardownOrg(orgB);
  });

  it("no lib/data owner-wide read function leaks organization B's rows into organization A's session", async () => {
    const sessionA = () => sessionFor(orgA.owner);

    const projectsList = await listProjects(sessionA());
    expect(projectsList.some((p) => p.id === orgB.project.id)).toBe(false);

    const activeProjects = await getActiveProjectsWithProgress(sessionA());
    expect(activeProjects.some((p) => p.id === orgB.project.id)).toBe(false);

    const carpenters = await listCarpenters(sessionA());
    expect(carpenters.some((c) => c.id === orgB.carpenter1.id || c.id === orgB.carpenter2.id)).toBe(false);

    const materialRequestsList = await listMaterialRequests(sessionA());
    expect(materialRequestsList.some((m) => m.projectId === orgB.project.id)).toBe(false);

    const openExtraWorkCases = await listAllOpenExtraWorkCases(sessionA());
    expect(openExtraWorkCases.some((c) => c.id === orgB.extraWorkCase.id)).toBe(false);

    const conversations = await listConversationsForOwner(sessionA());
    expect(conversations.some((c) => c.userId === orgB.carpenter1.id || c.userId === orgB.carpenter2.id)).toBe(false);

    const externalContactsList = await listExternalContacts(sessionA());
    expect(externalContactsList.some((c) => c.id === orgB.externalContact.id)).toBe(false);

    const teamStatus = await getTodayTeamStatus(sessionA());
    expect(teamStatus.some((s) => s.user.id === orgB.carpenter1.id || s.user.id === orgB.carpenter2.id)).toBe(false);

    const customersList = await listCustomers(sessionA());
    expect(customersList.some((c) => c.id === orgB.customer.id)).toBe(false);

    const inquiriesList = await listInquiries(sessionA());
    expect(inquiriesList.some((i) => i.id === orgB.inquiry.id)).toBe(false);

    const quotesList = await listQuotes(sessionA());
    expect(quotesList.some((q) => q.id === orgB.quote.id)).toBe(false);
  });

  it("no lib/data mutation can modify or move organization B's rows via an organization A session", async () => {
    const sessionA = () => sessionFor(orgA.owner);

    await expect(
      moveScheduleEntry(sessionA(), orgB.scheduleEntry.id, { startTime: "08:00" })
    ).rejects.toThrow("Schedule entry not found");

    await expect(reorderTasks(sessionA(), orgB.project.id, [orgB.task.id])).rejects.toThrow();

    // Confirm org B's own rows are genuinely untouched by the rejected attempts above.
    const [scheduleEntryAfter] = await db.select().from(scheduleEntries).where(eq(scheduleEntries.id, orgB.scheduleEntry.id));
    expect(scheduleEntryAfter.startTime).toBe("07:00:00");

    const [taskAfter] = await db.select().from(tasks).where(eq(tasks.id, orgB.task.id));
    expect(taskAfter.position).toBe(0);
  });

  it("getCustomerDetail throws for a cross-organization customer id even for an owner", async () => {
    const sessionA = () => sessionFor(orgA.owner);
    await expect(getCustomerDetail(sessionA(), orgB.customer.id)).rejects.toThrow();
  });

  it("createCustomerContact/createCustomerAddress/createCustomerNote all reject a foreign customerId and create no row", async () => {
    const sessionA = () => sessionFor(orgA.owner);

    await expect(createCustomerContact(sessionA(), orgB.customer.id, { name: "x" })).rejects.toThrow();
    await expect(createCustomerAddress(sessionA(), orgB.customer.id, { address: "x" })).rejects.toThrow();
    await expect(createCustomerNote(sessionA(), orgB.customer.id, "x")).rejects.toThrow();

    // Org B's customer already has exactly one of each from its own fixture -
    // confirm the rejected calls above didn't add a second row alongside it.
    const contactsAfter = await db.select().from(customerContacts).where(eq(customerContacts.customerId, orgB.customer.id));
    expect(contactsAfter).toHaveLength(1);

    const addressesAfter = await db.select().from(customerAddresses).where(eq(customerAddresses.customerId, orgB.customer.id));
    expect(addressesAfter).toHaveLength(1);

    const notesAfter = await db.select().from(customerNotes).where(eq(customerNotes.customerId, orgB.customer.id));
    expect(notesAfter).toHaveLength(1);
  });

  it("createProject/updateProject reject a foreign customerId or customerAddressId and create/change no row", async () => {
    const sessionA = () => sessionFor(orgA.owner);

    await expect(createProject(sessionA(), { name: "x", address: "y", customerId: orgB.customer.id })).rejects.toThrow();
    await expect(createProject(sessionA(), { name: "x", address: "y", customerAddressId: orgB.address.id })).rejects.toThrow();
    await expect(
      updateProject(sessionA(), orgA.project.id, { name: orgA.project.name, address: orgA.project.address, customerId: orgB.customer.id })
    ).rejects.toThrow();
    await expect(
      updateProject(sessionA(), orgA.project.id, {
        name: orgA.project.name,
        address: orgA.project.address,
        customerAddressId: orgB.address.id,
      })
    ).rejects.toThrow();

    const [projectAfter] = await db.select().from(projects).where(eq(projects.id, orgA.project.id));
    expect(projectAfter.customerId).toBeNull();
    expect(projectAfter.customerAddressId).toBeNull();
  });

  it("getQuoteDetail/updateQuoteDraft/sendQuote/sendQuoteFollowUp/createNewVersion/duplicateQuote all throw for a cross-organization quote id even for an owner of the other organization", async () => {
    const sessionA = () => sessionFor(orgA.owner);

    await expect(getQuoteDetail(sessionA(), orgB.quote.id)).rejects.toThrow("Quote not found");
    await expect(updateQuoteDraft(sessionA(), orgB.quote.id, { title: "x", lineItems: [] })).rejects.toThrow("Quote not found");
    await expect(sendQuote(sessionA(), orgB.quote.id)).rejects.toThrow("Quote not found");
    await expect(sendQuoteFollowUp(sessionA(), orgB.quote.id)).rejects.toThrow("Quote not found");
    await expect(createNewVersion(sessionA(), orgB.quote.id)).rejects.toThrow("Quote not found");
    await expect(duplicateQuote(sessionA(), orgB.quote.id, orgA.customer.id)).rejects.toThrow("Quote not found");
  });

  it("createQuote/duplicateQuote reject a foreign customerId or customerAddressId and create no row", async () => {
    const sessionA = () => sessionFor(orgA.owner);

    const quotesBefore = await db.select().from(quotes).where(eq(quotes.organizationId, orgA.org.id));

    await expect(createQuote(sessionA(), { customerId: orgB.customer.id, title: "x", lineItems: [] })).rejects.toThrow();
    await expect(
      createQuote(sessionA(), { customerId: orgA.customer.id, customerAddressId: orgB.address.id, title: "x", lineItems: [] })
    ).rejects.toThrow();
    await expect(duplicateQuote(sessionA(), orgA.quote.id, orgB.customer.id)).rejects.toThrow();
    await expect(duplicateQuote(sessionA(), orgA.quote.id, orgA.customer.id, orgB.address.id)).rejects.toThrow();

    // No new quote row was inserted by any of the four rejected calls above.
    const quotesAfter = await db.select().from(quotes).where(eq(quotes.organizationId, orgA.org.id));
    expect(quotesAfter).toHaveLength(quotesBefore.length);
  });

  it("a webhook payload naming organization B's providerMessageId updates only that one row, with no organization check involved at all", async () => {
    // Already proven generically in Task 8's own tests (no session/org is even
    // available to an inbound webhook); this case confirms the two
    // independently-seeded organizations' providerMessageId values never
    // collide with each other in the shared customer_communications table.
    const request = new Request("http://localhost/api/webhooks/resend", {
      method: "POST",
      body: JSON.stringify({ type: "email.delivered", data: { email_id: orgB.communication.providerMessageId } }),
    });
    const response = await postResendWebhook(request);
    expect(response.status).toBe(200);

    const [communicationBAfter] = await db
      .select()
      .from(customerCommunications)
      .where(eq(customerCommunications.id, orgB.communication.id));
    expect(communicationBAfter.status).toBe("delivered");

    const [communicationAAfter] = await db
      .select()
      .from(customerCommunications)
      .where(eq(customerCommunications.id, orgA.communication.id));
    expect(communicationAAfter.status).toBe("sent");
  });

  it("getQuoteByToken/acceptQuoteByToken/rejectQuoteByToken never resolve or mutate the other organization's quote - the one path in this plan with no session to check at all", async () => {
    // Step 1 (seeding both orgs' "sent" quotes with distinct accessTokens)
    // already happened in seedOrg/beforeAll.

    // Step 2: each org's token resolves to that org's own quote - not just
    // any row (which would hide a bug where the token is ignored entirely).
    const quoteFromTokenA = await getQuoteByToken(orgA.quote.accessToken!);
    expect(quoteFromTokenA?.id).toBe(orgA.quote.id);
    expect(quoteFromTokenA?.customerName).toBe(orgA.customer.name);

    const quoteFromTokenB = await getQuoteByToken(orgB.quote.accessToken!);
    expect(quoteFromTokenB?.id).toBe(orgB.quote.id);
    expect(quoteFromTokenB?.customerName).toBe(orgB.customer.name);

    // Step 3 onward is wrapped in try/finally: acceptQuoteByToken's
    // createProject call has a real side effect (a new project row,
    // auto-assigned to every active carpenter in organization A) that is not
    // one of seedOrg's own fixtures, so teardownOrg doesn't know about it and
    // it must be cleaned up here - even if an assertion below throws, which
    // is exactly the scenario this test exists to catch. Without the
    // finally, a thrown assertion would skip the cleanup and leave
    // quotes.projectId pointing at the orphaned project; afterAll's
    // teardownOrg(orgA) would then fail to delete the organization row with
    // an FK violation (no ON DELETE action from projects back to
    // organizations), which - teardownOrg(orgA) and teardownOrg(orgB) run
    // sequentially with no try/catch between them in afterAll - would skip
    // teardownOrg(orgB) entirely too, polluting the real dev DB with both
    // organizations' whole fixture sets.
    let createdProject: { id: number } | undefined;
    try {
      // Step 3: accept organization A's quote via its token. The synthetic
      // session acceptQuoteByToken builds internally for createProject must
      // derive its organizationId from the accepted row itself - confirm the
      // created project really lands in organization A, not B, by
      // re-selecting it directly rather than trusting the return value alone.
      const { quote: acceptedQuote, project } = await acceptQuoteByToken(orgA.quote.accessToken!, "Org A Visitor", "1.2.3.4");
      createdProject = project;
      expect(acceptedQuote.id).toBe(orgA.quote.id);

      const [createdProjectRow] = await db.select().from(projects).where(eq(projects.id, project.id));
      expect(createdProjectRow.organizationId).toBe(orgA.org.id);

      // Step 4: organization B's quote must be completely untouched by the
      // accept call above.
      const [quoteBAfterAccept] = await db.select().from(quotes).where(eq(quotes.id, orgB.quote.id));
      expect(quoteBAfterAccept.status).toBe("sent");
      expect(quoteBAfterAccept.respondedAt).toBeNull();
      expect(quoteBAfterAccept.respondedByName).toBeNull();
      expect(quoteBAfterAccept.projectId).toBeNull();

      // Step 5: reject organization B's quote via its own token.
      const rejectedQuote = await rejectQuoteByToken(orgB.quote.accessToken!, "Org B Visitor", "5.6.7.8", "For dyrt");
      expect(rejectedQuote.id).toBe(orgB.quote.id);
      expect(rejectedQuote.status).toBe("rejected");

      // Step 6: organization A's quote must be completely unaffected by the
      // reject call on organization B's token - still exactly as step 3 left
      // it, proving the guarded UPDATE's WHERE accessToken = ? is the real
      // isolation mechanism, not an accident of call order.
      const [quoteAAfterReject] = await db.select().from(quotes).where(eq(quotes.id, orgA.quote.id));
      expect(quoteAAfterReject.status).toBe("accepted");
      expect(quoteAAfterReject.respondedByName).toBe("Org A Visitor");
      expect(quoteAAfterReject.projectId).toBe(project.id);
    } finally {
      // Null the quote's projectId first: projects.id is referenced by
      // quotes.projectId with no ON DELETE action, so the project row can't
      // be deleted while the quote still points to it.
      if (createdProject) {
        await db.update(quotes).set({ projectId: null }).where(eq(quotes.id, orgA.quote.id));
        await deleteAllAssignmentsForProject(createdProject.id);
        await deleteTestProject(createdProject.id);
      }
    }
  });
});
