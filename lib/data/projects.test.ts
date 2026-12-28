import { describe, it, expect, afterEach, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import {
  createTestUser,
  createTestProject,
  deleteTestUser,
  deleteTestProject,
  deleteAllAssignmentsForProject,
  deleteAllTasksForProject,
  deleteAllPhotosForProject,
  deleteAllDocumentsForProject,
  deleteAllNotesForProject,
  createTestCustomer,
  deleteTestCustomer,
  deleteTestWebhookSubscription,
} from "@/db/test-helpers";
import {
  projects,
  projectAssignments,
  tasks,
  timeEntries,
  projectPhotos,
  projectDocuments,
  projectNotes,
  extraWorkCases,
  extraWorkCaseTags,
  organizations,
} from "@/db/schema";
import { db } from "@/db";
import {
  listProjects,
  createProject,
  getProjectAssignees,
  getProjectDepth,
  getProjectDetail,
  getProjectOwnHoursSplit,
  getProjectTimeTargetSplit,
  getProjectPhaseSummaries,
  getBlokHoursSummaries,
  listMyProjects,
  listMyProjectCheckinCandidates,
  getProjectsOverview,
  getProjectActivity,
  updateProjectStatus,
  updateProject,
  updateProjectTarget,
  deleteProject,
  listAllProjectNodesForComparison,
  assignEmployeeToProject,
  ensureProjectAssignment,
  bulkAssignEmployeesToProject,
} from "./projects";
import { createExtraWorkCase } from "./extra-work";
import { createCustomerAddress } from "./customers";
import { createWebhookSubscription } from "./webhooks";
import type { AppSession } from "./session";

const cleanupUsers: number[] = [];
const cleanupProjects: number[] = [];
const cleanupOrgs: number[] = [];
const cleanupCustomers: number[] = [];
const cleanupSubscriptions: number[] = [];

// Same reasoning as lib/data/webhooks.test.ts/lib/data/quotes.test.ts: the
// Neon HTTP driver issues every DB query via fetch() too, so createProject's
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
  const projectIds = cleanupProjects.splice(0);
  const userIds = cleanupUsers.splice(0);
  const orgIds = cleanupOrgs.splice(0);
  const customerIds = cleanupCustomers.splice(0);
  for (const id of cleanupSubscriptions.splice(0)) await deleteTestWebhookSubscription(id);
  await Promise.all(projectIds.map(deleteAllAssignmentsForProject));
  await Promise.all(projectIds.map(deleteTestProject));
  // Customers after projects: projects.customerId/customerAddressId reference
  // customers/customer_addresses with no cascade, so a still-referencing
  // project row would block this delete.
  await Promise.all(customerIds.map(deleteTestCustomer));
  await Promise.all(userIds.map(deleteTestUser));
  // Orgs last: users/projects/customers above still reference their
  // organization_id row until their own deletes above have committed.
  await Promise.all(orgIds.map((id) => db.delete(organizations).where(eq(organizations.id, id))));
  vi.unstubAllGlobals();
  webhookFetchMock.mockReset();
});

function sessionFor(user: { id: number; role: "owner" | "carpenter"; organizationId: number }): AppSession {
  return { user: { id: user.id, role: user.role, organizationId: user.organizationId } };
}

describe("listProjects", () => {
  it("returns projects for an owner session", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const project = await createTestProject({ name: "Integration Test Project" });
    cleanupProjects.push(project.id);

    const result = await listProjects(sessionFor(owner));
    expect(result.some((p) => p.id === project.id)).toBe(true);
  });

  it("rejects a carpenter session", async () => {
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);

    await expect(listProjects(sessionFor(carpenter))).rejects.toThrow("Not authorized");
  });
});

describe("createProject", () => {
  it("creates a project for an owner session", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);

    const project = await createProject(sessionFor(owner), {
      name: "New Roof",
      address: "Testvej 1, 1000 Test",
    });
    cleanupProjects.push(project.id);

    expect(project.name).toBe("New Roof");
    expect(project.status).toBe("planned");
  });

  it("rejects a carpenter session", async () => {
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);

    await expect(
      createProject(sessionFor(carpenter), { name: "New Roof", address: "Testvej 1, 1000 Test" })
    ).rejects.toThrow("Not authorized");
  });

  it("allows exactly two levels (Etape under a project, Blok under an Etape) and inherits the address when none is given", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const top = await createTestProject({ address: "Hovedgade 1" });
    cleanupProjects.push(top.id);

    const etape = await createProject(sessionFor(owner), { name: "Etape A", parentProjectId: top.id });
    const blok = await createProject(sessionFor(owner), { name: "Hus 1", parentProjectId: etape.id, address: "Hovedgade 1B" });

    try {
      expect(etape.address).toBe("Hovedgade 1");
      expect(blok.address).toBe("Hovedgade 1B");
    } finally {
      // Deepest first: a parent can't be deleted while a child still points at
      // it via parentProjectId, and cleanupProjects' afterEach runs in
      // parallel, so these two must not go through it. In a finally, so a
      // failed assertion above still doesn't orphan them and break top's own
      // cleanup.
      await deleteTestProject(blok.id);
      await deleteTestProject(etape.id);
    }
  });

  it("refuses a third level (a project under a Blok)", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const top = await createTestProject();
    cleanupProjects.push(top.id);
    const etape = await createProject(sessionFor(owner), { name: "Etape A", parentProjectId: top.id });
    const blok = await createProject(sessionFor(owner), { name: "Hus 1", parentProjectId: etape.id });

    try {
      await expect(
        createProject(sessionFor(owner), { name: "Too Deep", parentProjectId: blok.id })
      ).rejects.toThrow("Kan ikke oprette endnu et niveau under en blok");
    } finally {
      await deleteTestProject(blok.id);
      await deleteTestProject(etape.id);
    }
  });

  it("rejects a top-level project with no address", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);

    await expect(createProject(sessionFor(owner), { name: "No Address" })).rejects.toThrow("Adresse er påkrævet");
  });

  it("accepts a project's own organization's customerId and customerAddressId", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const session: AppSession = { user: { id: owner.id, role: "owner", organizationId: owner.organizationId } };
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);
    const address = await createCustomerAddress(session, customer.id, { address: "Testvej 5" });

    const project = await createProject(session, {
      name: "x",
      address: "y",
      customerId: customer.id,
      customerAddressId: address.id,
    });
    cleanupProjects.push(project.id);

    expect(project.customerId).toBe(customer.id);
    expect(project.customerAddressId).toBe(address.id);
  });

  it("I6: fires a project.created webhook whose delivered payload matches the created project", async () => {
    // Isolated org (own createOrgBFixtures-style setup, not the shared
    // default org) so no other, concurrently-running test's project.created
    // emission can land on this subscription too.
    const [org] = await db.insert(organizations).values({ name: "Org (projects.test I6 webhook)" }).returning();
    cleanupOrgs.push(org.id);
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    cleanupUsers.push(owner.id);
    const session = sessionFor(owner);

    const { subscription } = await createWebhookSubscription(session, {
      url: "https://example.com/i6-webhook",
      eventTypes: ["project.created"],
    });
    cleanupSubscriptions.push(subscription.id);

    webhookFetchMock.mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal("fetch", webhookFetchStub);

    const project = await createProject(session, { name: "Webhook-testprojekt", address: "Webhookvej 1" });
    cleanupProjects.push(project.id);

    // scheduleWebhookEvent's fallback path (after() throws outside a
    // request scope in this test environment - see lib/data/webhooks.ts)
    // fires emitWebhookEvent without awaiting it, so the delivery lands
    // asynchronously after createProject itself has already returned.
    await vi.waitFor(() => expect(webhookFetchMock).toHaveBeenCalled(), { timeout: 5000 });

    const [, init] = webhookFetchMock.mock.calls[0];
    const body = JSON.parse(init.body as string);
    expect(body.event).toBe("project.created");
    expect(body.data.id).toBe(project.id);
    expect(body.data.name).toBe("Webhook-testprojekt");
    expect(body.data.address).toBe("Webhookvej 1");
    expect(body.data.organizationId).toBe(org.id);
  });
});

describe("getProjectDepth", () => {
  it("reports 0 for a top-level project, 1 for an Etape, 2 for a Blok", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const top = await createTestProject();
    cleanupProjects.push(top.id);
    const etape = await createProject(sessionFor(owner), { name: "Etape A", parentProjectId: top.id });
    const blok = await createProject(sessionFor(owner), { name: "Hus 1", parentProjectId: etape.id });

    try {
      expect(await getProjectDepth(sessionFor(owner), top.id)).toBe(0);
      expect(await getProjectDepth(sessionFor(owner), etape.id)).toBe(1);
      expect(await getProjectDepth(sessionFor(owner), blok.id)).toBe(2);
    } finally {
      await deleteTestProject(blok.id);
      await deleteTestProject(etape.id);
    }
  });
});

describe("getProjectDetail", () => {
  it("lets a carpenter assigned only to a Blok also view its parent Etape and grandparent Project (not just the Blok itself)", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const top = await createTestProject({ name: "Søndervænget" });
    cleanupProjects.push(top.id);
    const etape = await createProject(sessionFor(owner), { name: "Etape 1", parentProjectId: top.id });
    const blok5 = await createProject(sessionFor(owner), { name: "Blok 5", parentProjectId: etape.id });
    // Matches how real scheduling assigns a carpenter: only to the specific
    // leaf (schedulable) project they're booked onto.
    await db.insert(projectAssignments).values({ projectId: blok5.id, userId: carpenter.id, organizationId: blok5.organizationId });

    try {
      await expect(getProjectDetail(sessionFor(carpenter), blok5.id)).resolves.toMatchObject({ name: "Blok 5" });
      await expect(getProjectDetail(sessionFor(carpenter), etape.id)).resolves.toMatchObject({ name: "Etape 1" });
      await expect(getProjectDetail(sessionFor(carpenter), top.id)).resolves.toMatchObject({ name: "Søndervænget" });
    } finally {
      await deleteAllAssignmentsForProject(blok5.id);
      await deleteTestProject(blok5.id);
      await deleteTestProject(etape.id);
    }
  });

  it("does not let that same carpenter view an unrelated sibling Blok under the same Etape", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const top = await createTestProject();
    cleanupProjects.push(top.id);
    const etape = await createProject(sessionFor(owner), { name: "Etape 1", parentProjectId: top.id });
    const blok5 = await createProject(sessionFor(owner), { name: "Blok 5", parentProjectId: etape.id });
    const blok1 = await createProject(sessionFor(owner), { name: "Blok 1", parentProjectId: etape.id });
    await db.insert(projectAssignments).values({ projectId: blok5.id, userId: carpenter.id, organizationId: blok5.organizationId });

    try {
      await expect(getProjectDetail(sessionFor(carpenter), blok1.id)).rejects.toThrow("Not authorized");
    } finally {
      await deleteAllAssignmentsForProject(blok5.id);
      await deleteTestProject(blok5.id);
      await deleteTestProject(blok1.id);
      await deleteTestProject(etape.id);
    }
  });

  it("still rejects a carpenter with no assignment anywhere in the tree", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const top = await createTestProject();
    cleanupProjects.push(top.id);
    const etape = await createProject(sessionFor(owner), { name: "Etape 1", parentProjectId: top.id });

    try {
      await expect(getProjectDetail(sessionFor(carpenter), etape.id)).rejects.toThrow("Not authorized");
      await expect(getProjectDetail(sessionFor(carpenter), top.id)).rejects.toThrow("Not authorized");
    } finally {
      await deleteTestProject(etape.id);
    }
  });

  it("still lets an owner view anything regardless of assignment", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);

    await expect(getProjectDetail(sessionFor(owner), project.id)).resolves.toMatchObject({ id: project.id });
  });
});

describe("getProjectPhaseSummaries / getBlokHoursSummaries", () => {
  it("rolls a Blok's hours up into its Etape, split by production vs extra-work", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const top = await createTestProject();
    cleanupProjects.push(top.id);
    const etape = await createProject(sessionFor(owner), { name: "Etape A", parentProjectId: top.id });
    const blok = await createProject(sessionFor(owner), { name: "Hus 1", parentProjectId: etape.id });
    const workCase = await createExtraWorkCase(sessionFor(owner), { projectId: blok.id, title: "Ekstra" });

    const [production] = await db
      .insert(timeEntries)
      .values({
        organizationId: blok.organizationId,
        userId: carpenter.id,
        projectId: blok.id,
        type: "work",
        startedAt: new Date("2026-09-08T07:00:00Z"),
        endedAt: new Date("2026-09-08T11:00:00Z"),
        bonusEligible: true,
      })
      .returning();
    const [extra] = await db
      .insert(timeEntries)
      .values({
        organizationId: blok.organizationId,
        userId: carpenter.id,
        projectId: blok.id,
        type: "work",
        startedAt: new Date("2026-09-08T11:00:00Z"),
        endedAt: new Date("2026-09-08T12:00:00Z"),
        extraWorkCaseId: workCase.id,
        bonusEligible: false,
      })
      .returning();

    try {
      const phases = await getProjectPhaseSummaries(sessionFor(owner), top.id);
      const etapeRow = phases.find((p) => p.id === etape.id)!;
      expect(etapeRow.productionMinutes).toBe(240);
      expect(etapeRow.extraMinutes).toBe(60);
      expect(etapeRow.totalMinutes).toBe(300);

      const bloks = await getBlokHoursSummaries(sessionFor(owner), etape.id);
      const blokRow = bloks.find((b) => b.id === blok.id)!;
      expect(blokRow.productionMinutes).toBe(240);
      expect(blokRow.extraMinutes).toBe(60);
    } finally {
      await db.delete(timeEntries).where(eq(timeEntries.id, production.id));
      await db.delete(timeEntries).where(eq(timeEntries.id, extra.id));
      await db.delete(extraWorkCases).where(eq(extraWorkCases.id, workCase.id));
      await deleteTestProject(blok.id);
      await deleteTestProject(etape.id);
    }
  });
});

describe("listMyProjects", () => {
  it("returns only projects the caller is assigned to", async () => {
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const assignedProject = await createTestProject({ name: "Assigned To Me" });
    cleanupProjects.push(assignedProject.id);
    const unassignedProject = await createTestProject({ name: "Not Mine" });
    cleanupProjects.push(unassignedProject.id);

    await db.insert(projectAssignments).values({ projectId: assignedProject.id, userId: carpenter.id, organizationId: assignedProject.organizationId });

    const result = await listMyProjects(sessionFor(carpenter));
    expect(result.some((p) => p.name === "Assigned To Me")).toBe(true);
    expect(result.some((p) => p.name === "Not Mine")).toBe(false);
  });
});

describe("listMyProjectCheckinCandidates", () => {
  it("returns only assigned, non-removed projects whose address has both coordinates set", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const ownerSession = sessionFor(owner);
    const carpenter = await createTestUser({ role: "carpenter", organizationId: owner.organizationId });
    cleanupUsers.push(carpenter.id);

    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);
    const addressWithCoords = await createCustomerAddress(ownerSession, customer.id, {
      address: "Med koordinater",
      latitude: 55.6761,
      longitude: 12.5683,
    });
    const addressWithoutCoords = await createCustomerAddress(ownerSession, customer.id, { address: "Uden koordinater" });

    const withCoords = await createTestProject({ organizationId: owner.organizationId, name: "Med GPS" });
    cleanupProjects.push(withCoords.id);
    await updateProject(ownerSession, withCoords.id, {
      name: withCoords.name,
      address: withCoords.address,
      customerId: customer.id,
      customerAddressId: addressWithCoords.id,
    });

    const withoutCoords = await createTestProject({ organizationId: owner.organizationId, name: "Uden GPS" });
    cleanupProjects.push(withoutCoords.id);
    await updateProject(ownerSession, withoutCoords.id, {
      name: withoutCoords.name,
      address: withoutCoords.address,
      customerId: customer.id,
      customerAddressId: addressWithoutCoords.id,
    });

    const removedAssignment = await createTestProject({ organizationId: owner.organizationId, name: "Fjernet tildeling" });
    cleanupProjects.push(removedAssignment.id);
    await updateProject(ownerSession, removedAssignment.id, {
      name: removedAssignment.name,
      address: removedAssignment.address,
      customerId: customer.id,
      customerAddressId: addressWithCoords.id,
    });

    const unassigned = await createTestProject({ organizationId: owner.organizationId, name: "Ikke tildelt" });
    cleanupProjects.push(unassigned.id);
    await updateProject(ownerSession, unassigned.id, {
      name: unassigned.name,
      address: unassigned.address,
      customerId: customer.id,
      customerAddressId: addressWithCoords.id,
    });

    await db.insert(projectAssignments).values([
      { projectId: withCoords.id, userId: carpenter.id, organizationId: owner.organizationId },
      { projectId: withoutCoords.id, userId: carpenter.id, organizationId: owner.organizationId },
      { projectId: removedAssignment.id, userId: carpenter.id, organizationId: owner.organizationId, removedAt: new Date() },
    ]);

    const result = await listMyProjectCheckinCandidates(sessionFor(carpenter));

    expect(result).toEqual([{ projectId: withCoords.id, projectName: "Med GPS", lat: 55.6761, lng: 12.5683 }]);
  });

  it("excludes a parent/grouping project (one with a child Etape) even when it has coordinates itself - a carpenter can only ever log time on the leaf", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const ownerSession = sessionFor(owner);
    const carpenter = await createTestUser({ role: "carpenter", organizationId: owner.organizationId });
    cleanupUsers.push(carpenter.id);

    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);
    const addressWithCoords = await createCustomerAddress(ownerSession, customer.id, {
      address: "Med koordinater",
      latitude: 55.6761,
      longitude: 12.5683,
    });

    const parent = await createTestProject({ organizationId: owner.organizationId, name: "Overordnet projekt" });
    await updateProject(ownerSession, parent.id, {
      name: parent.name,
      address: parent.address,
      customerId: customer.id,
      customerAddressId: addressWithCoords.id,
    });
    const child = await createTestProject({ organizationId: owner.organizationId, name: "Etape 1", parentProjectId: parent.id });
    await updateProject(ownerSession, child.id, {
      name: child.name,
      address: child.address,
      customerId: customer.id,
      customerAddressId: addressWithCoords.id,
    });

    try {
      await db.insert(projectAssignments).values([
        { projectId: parent.id, userId: carpenter.id, organizationId: owner.organizationId },
        { projectId: child.id, userId: carpenter.id, organizationId: owner.organizationId },
      ]);

      const result = await listMyProjectCheckinCandidates(sessionFor(carpenter));

      expect(result).toEqual([{ projectId: child.id, projectName: "Etape 1", lat: 55.6761, lng: 12.5683 }]);
    } finally {
      await deleteAllAssignmentsForProject(parent.id);
      await deleteAllAssignmentsForProject(child.id);
      // Child before parent: child.parentProjectId still references parent.id.
      await deleteTestProject(child.id);
      await deleteTestProject(parent.id);
    }
  });
});

describe("getProjectsOverview", () => {
  it("reports real task completion, team, week hours, and overdue status", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const onTrack = await createTestProject({ name: "On Track Project", status: "active" });
    cleanupProjects.push(onTrack.id);
    const overdue = await createTestProject({ name: "Overdue Project", status: "active", endDate: "2020-01-01" });
    cleanupProjects.push(overdue.id);

    await db.insert(projectAssignments).values({ projectId: onTrack.id, userId: carpenter.id, organizationId: onTrack.organizationId });
    await db.insert(tasks).values({ projectId: onTrack.id, title: "Task 1", status: "completed", organizationId: onTrack.organizationId });
    await db.insert(tasks).values({ projectId: onTrack.id, title: "Task 2", status: "not_started", organizationId: onTrack.organizationId });

    const weekStart = "2026-09-07";
    const [entry] = await db
      .insert(timeEntries)
      .values({
        organizationId: onTrack.organizationId,
        userId: carpenter.id,
        projectId: onTrack.id,
        type: "work",
        startedAt: new Date("2026-09-08T07:00:00Z"),
        endedAt: new Date("2026-09-08T11:00:00Z"),
      })
      .returning();

    try {
      const rows = await getProjectsOverview(sessionFor(owner), weekStart);
      const onTrackRow = rows.find((r) => r.id === onTrack.id)!;
      const overdueRow = rows.find((r) => r.id === overdue.id)!;

      expect(onTrackRow.taskCount).toBe(2);
      expect(onTrackRow.completedTaskCount).toBe(1);
      expect(onTrackRow.team.some((m) => m.id === carpenter.id)).toBe(true);
      expect(onTrackRow.weekMinutes).toBe(240);
      expect(onTrackRow.overdue).toBe(false);
      expect(overdueRow.overdue).toBe(true);
    } finally {
      await db.delete(timeEntries).where(eq(timeEntries.id, entry.id));
      await deleteAllTasksForProject(onTrack.id);
    }
  });

  it("rejects a carpenter session", async () => {
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);

    await expect(getProjectsOverview(sessionFor(carpenter), "2026-09-07")).rejects.toThrow("Not authorized");
  });

  it("counts an entry started just after Copenhagen midnight on the week's first day, even though that instant is still the previous day in UTC", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject({ name: "Midnight Boundary Project" });
    cleanupProjects.push(project.id);

    const weekStart = "2026-09-07"; // a Monday, during CEST (UTC+2)
    // 2026-09-07T00:30 Copenhagen time == 2026-09-06T22:30 UTC.
    const [entry] = await db
      .insert(timeEntries)
      .values({
        organizationId: project.organizationId,
        userId: carpenter.id,
        projectId: project.id,
        type: "work",
        startedAt: new Date("2026-09-06T22:30:00Z"),
        endedAt: new Date("2026-09-06T23:00:00Z"),
      })
      .returning();

    try {
      const rows = await getProjectsOverview(sessionFor(owner), weekStart);
      const row = rows.find((r) => r.id === project.id)!;
      expect(row.weekMinutes).toBe(30);
    } finally {
      await db.delete(timeEntries).where(eq(timeEntries.id, entry.id));
    }
  });

  it("rolls a Blok's hours all the way up into its top-level project's total (not just its direct Etape)", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const top = await createTestProject({ name: "Deep Project" });
    cleanupProjects.push(top.id);
    const etape = await createProject(sessionFor(owner), { name: "Etape A", parentProjectId: top.id });
    const blok = await createProject(sessionFor(owner), { name: "Hus 1", parentProjectId: etape.id });

    const weekStart = "2026-09-07";
    const [entry] = await db
      .insert(timeEntries)
      .values({
        organizationId: blok.organizationId,
        userId: carpenter.id,
        projectId: blok.id,
        type: "work",
        startedAt: new Date("2026-09-08T07:00:00Z"),
        endedAt: new Date("2026-09-08T09:00:00Z"),
      })
      .returning();

    try {
      const rows = await getProjectsOverview(sessionFor(owner), weekStart);
      const topRow = rows.find((r) => r.id === top.id)!;
      expect(topRow.weekMinutes).toBe(120);
    } finally {
      await db.delete(timeEntries).where(eq(timeEntries.id, entry.id));
      await deleteTestProject(blok.id);
      await deleteTestProject(etape.id);
    }
  });
});

describe("getProjectActivity", () => {
  it("merges real photo, document, and note events with the project's own creation, newest first", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);

    await db
      .insert(projectPhotos)
      .values({ projectId: project.id, userId: carpenter.id, blobUrl: "https://blob.test/a.jpg", organizationId: project.organizationId });
    await db.insert(projectDocuments).values({
      projectId: project.id,
      uploadedBy: carpenter.id,
      blobUrl: "https://blob.test/a.pdf",
      filename: "tegning.pdf",
      organizationId: project.organizationId,
    });
    await db
      .insert(projectNotes)
      .values({ projectId: project.id, userId: carpenter.id, body: "Husk stiger", organizationId: project.organizationId });

    try {
      const activity = await getProjectActivity(sessionFor(owner), project.id);

      expect(activity.some((a) => a.kind === "photo" && a.actorName === carpenter.name)).toBe(true);
      expect(activity.some((a) => a.kind === "document" && a.filename === "tegning.pdf")).toBe(true);
      expect(activity.some((a) => a.kind === "note" && a.actorName === carpenter.name)).toBe(true);
      expect(activity.some((a) => a.kind === "created")).toBe(true);

      for (let i = 1; i < activity.length; i++) {
        expect(activity[i - 1].createdAt.getTime()).toBeGreaterThanOrEqual(activity[i].createdAt.getTime());
      }
    } finally {
      await deleteAllPhotosForProject(project.id);
      await deleteAllDocumentsForProject(project.id);
      await deleteAllNotesForProject(project.id);
    }
  });

  it("rejects a carpenter session with no assignment", async () => {
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);

    await expect(getProjectActivity(sessionFor(carpenter), project.id)).rejects.toThrow("Not authorized");
  });
});

describe("getProjectAssignees", () => {
  it("returns assigned users for an authorized session", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);

    await db.insert(projectAssignments).values({ projectId: project.id, userId: carpenter.id, organizationId: project.organizationId });

    const assignees = await getProjectAssignees(sessionFor(owner), project.id);
    expect(assignees.some((a) => a.id === carpenter.id)).toBe(true);
  });
});

describe("updateProjectStatus", () => {
  it("lets the owner change status, rejects a carpenter, and rejects an unknown project", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject({ status: "active" });
    cleanupProjects.push(project.id);

    const updated = await updateProjectStatus(sessionFor(owner), project.id, "completed");
    expect(updated.status).toBe("completed");

    await expect(updateProjectStatus(sessionFor(carpenter), project.id, "planned")).rejects.toThrow("Not authorized");
    await expect(updateProjectStatus(sessionFor(owner), 999999, "planned")).rejects.toThrow("Project not found");
  });
});

describe("updateProject", () => {
  it("lets the owner change name, address, description and dates, rejects a carpenter, and rejects an unknown project", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject({ name: "Old Name", address: "Old Address 1" });
    cleanupProjects.push(project.id);

    const updated = await updateProject(sessionFor(owner), project.id, {
      name: "New Name",
      address: "New Address 2",
      description: "New description",
      startDate: "2026-01-01",
      endDate: "2026-06-30",
    });
    expect(updated.name).toBe("New Name");
    expect(updated.address).toBe("New Address 2");
    expect(updated.description).toBe("New description");
    expect(updated.startDate).toBe("2026-01-01");
    expect(updated.endDate).toBe("2026-06-30");

    await expect(
      updateProject(sessionFor(carpenter), project.id, { name: "Hacked", address: "Nope" })
    ).rejects.toThrow("Not authorized");
    await expect(
      updateProject(sessionFor(owner), 999999, { name: "Nope", address: "Nope" })
    ).rejects.toThrow("Project not found");
    await expect(
      updateProject(sessionFor(owner), project.id, { name: "New Name", address: "" })
    ).rejects.toThrow("Adresse er påkrævet");
  });

  it("clears description/startDate/endDate when explicitly set to null, and leaves them as-is when omitted", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const project = await createTestProject({ name: "Name", address: "Address 1" });
    cleanupProjects.push(project.id);

    await updateProject(sessionFor(owner), project.id, {
      name: "Name",
      address: "Address 1",
      description: "Some description",
      startDate: "2026-01-01",
      endDate: "2026-06-30",
    });

    const untouched = await updateProject(sessionFor(owner), project.id, { name: "Name", address: "Address 1" });
    expect(untouched.description).toBe("Some description");
    expect(untouched.startDate).toBe("2026-01-01");
    expect(untouched.endDate).toBe("2026-06-30");

    const cleared = await updateProject(sessionFor(owner), project.id, {
      name: "Name",
      address: "Address 1",
      description: null,
      startDate: null,
      endDate: null,
    });
    expect(cleared.description).toBeNull();
    expect(cleared.startDate).toBeNull();
    expect(cleared.endDate).toBeNull();
  });
});

describe("updateProjectTarget", () => {
  it("lets the owner set a target and read it back via getProjectOwnHoursSplit, and clear it again", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);

    const updated = await updateProjectTarget(sessionFor(owner), project.id, 12000);
    expect(updated.targetMinutes).toBe(12000);

    const split = await getProjectOwnHoursSplit(sessionFor(owner), project.id);
    expect(split.targetMinutes).toBe(12000);

    const cleared = await updateProjectTarget(sessionFor(owner), project.id, null);
    expect(cleared.targetMinutes).toBeNull();
  });

  it("rejects a carpenter session", async () => {
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);

    await expect(updateProjectTarget(sessionFor(carpenter), project.id, 12000)).rejects.toThrow("Not authorized");
  });

  it("is visible to an assigned carpenter's own read, matching the owner's real database value", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);
    await db.insert(projectAssignments).values({ projectId: project.id, userId: carpenter.id, organizationId: project.organizationId });

    await updateProjectTarget(sessionFor(owner), project.id, 12000);

    const ownerView = await getProjectOwnHoursSplit(sessionFor(owner), project.id);
    const carpenterView = await getProjectOwnHoursSplit(sessionFor(carpenter), project.id);
    expect(carpenterView.targetMinutes).toBe(ownerView.targetMinutes);
  });

  it("rejects an unassigned carpenter's read", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);
    await updateProjectTarget(sessionFor(owner), project.id, 12000);

    await expect(getProjectOwnHoursSplit(sessionFor(carpenter), project.id)).rejects.toThrow("Not authorized");
  });

  it("has no target by default (null), and surfaces on phase/blok summaries once set", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const top = await createTestProject();
    cleanupProjects.push(top.id);
    const etape = await createProject(sessionFor(owner), { name: "Etape A", parentProjectId: top.id });

    const defaultSplit = await getProjectOwnHoursSplit(sessionFor(owner), etape.id);
    expect(defaultSplit.targetMinutes).toBeNull();

    await updateProjectTarget(sessionFor(owner), etape.id, 6000);
    const phases = await getProjectPhaseSummaries(sessionFor(owner), top.id);
    const etapeRow = phases.find((p) => p.id === etape.id)!;
    expect(etapeRow.targetMinutes).toBe(6000);

    await deleteTestProject(etape.id);
  });
});

describe("getProjectTimeTargetSplit", () => {
  it("rolls descendant hours up into a target set on a non-leaf Project or Etape (getProjectOwnHoursSplit alone would wrongly read zero)", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const top = await createTestProject();
    cleanupProjects.push(top.id);
    const etape = await createProject(sessionFor(owner), { name: "Etape A", parentProjectId: top.id });
    const blok = await createProject(sessionFor(owner), { name: "Hus 1", parentProjectId: etape.id });

    // All real work is logged on the leaf Blok - carpenters can only ever be
    // assigned/scheduled onto a schedulable (leaf) project, never a parent.
    const [entry] = await db
      .insert(timeEntries)
      .values({
        organizationId: blok.organizationId,
        userId: carpenter.id,
        projectId: blok.id,
        type: "work",
        startedAt: new Date("2026-09-08T07:00:00Z"),
        endedAt: new Date("2026-09-08T11:00:00Z"), // 4h = 240 minutes
        bonusEligible: true,
      })
      .returning();

    await updateProjectTarget(sessionFor(owner), top.id, 10 * 60);
    await updateProjectTarget(sessionFor(owner), etape.id, 10 * 60);

    try {
      // The bug this guards: getProjectOwnHoursSplit only looks at the
      // node's own time_entries row and would report 0 here even though
      // 240 real minutes are logged two levels down.
      const topOwnOnly = await getProjectOwnHoursSplit(sessionFor(owner), top.id);
      expect(topOwnOnly.productionMinutes).toBe(0);

      const topRolledUp = await getProjectTimeTargetSplit(sessionFor(owner), top.id);
      expect(topRolledUp.productionMinutes).toBe(240);
      expect(topRolledUp.targetMinutes).toBe(10 * 60);

      const etapeRolledUp = await getProjectTimeTargetSplit(sessionFor(owner), etape.id);
      expect(etapeRolledUp.productionMinutes).toBe(240);

      const blokRolledUp = await getProjectTimeTargetSplit(sessionFor(owner), blok.id);
      expect(blokRolledUp.productionMinutes).toBe(240);
      expect(blokRolledUp.targetMinutes).toBeNull();
    } finally {
      await db.delete(timeEntries).where(eq(timeEntries.id, entry.id));
      await deleteTestProject(blok.id);
      await deleteTestProject(etape.id);
    }
  });

  it("matches getProjectOwnHoursSplit on a leaf project (no descendants to roll up)", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);
    await updateProjectTarget(sessionFor(owner), project.id, 5 * 60);
    const [entry] = await db
      .insert(timeEntries)
      .values({
        organizationId: project.organizationId,
        userId: carpenter.id,
        projectId: project.id,
        type: "work",
        startedAt: new Date("2026-09-08T07:00:00Z"),
        endedAt: new Date("2026-09-08T09:00:00Z"),
        bonusEligible: true,
      })
      .returning();

    try {
      const ownOnly = await getProjectOwnHoursSplit(sessionFor(owner), project.id);
      const rolledUp = await getProjectTimeTargetSplit(sessionFor(owner), project.id);
      expect(rolledUp).toEqual(ownOnly);
    } finally {
      await db.delete(timeEntries).where(eq(timeEntries.id, entry.id));
    }
  });

  it("is visible identically to an assigned carpenter, against real database values", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const top = await createTestProject();
    cleanupProjects.push(top.id);
    const etape = await createProject(sessionFor(owner), { name: "Etape A", parentProjectId: top.id });
    await db.insert(projectAssignments).values({ projectId: etape.id, userId: carpenter.id, organizationId: etape.organizationId });
    await updateProjectTarget(sessionFor(owner), etape.id, 8 * 60);

    try {
      const ownerView = await getProjectTimeTargetSplit(sessionFor(owner), etape.id);
      const carpenterView = await getProjectTimeTargetSplit(sessionFor(carpenter), etape.id);
      expect(carpenterView).toEqual(ownerView);
    } finally {
      await deleteAllAssignmentsForProject(etape.id);
      await deleteTestProject(etape.id);
    }
  });

  it("rejects an unassigned carpenter", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);

    await expect(getProjectTimeTargetSplit(sessionFor(carpenter), project.id)).rejects.toThrow("Not authorized");
  });
});

describe("deleteProject", () => {
  it("removes the project along with its assignments, tasks, and photos", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject();

    await db.insert(projectAssignments).values({ projectId: project.id, userId: carpenter.id, organizationId: project.organizationId });
    const [task] = await db
      .insert(tasks)
      .values({ projectId: project.id, title: "Test task", organizationId: project.organizationId })
      .returning();
    const [photo] = await db
      .insert(projectPhotos)
      .values({ projectId: project.id, userId: carpenter.id, blobUrl: "https://example.com/x.png", organizationId: project.organizationId })
      .returning();

    await deleteProject(sessionFor(owner), project.id);

    expect(await db.select().from(projects).where(eq(projects.id, project.id))).toHaveLength(0);
    expect(await db.select().from(projectAssignments).where(eq(projectAssignments.projectId, project.id))).toHaveLength(0);
    expect(await db.select().from(tasks).where(eq(tasks.id, task.id))).toHaveLength(0);
    expect(await db.select().from(projectPhotos).where(eq(projectPhotos.id, photo.id))).toHaveLength(0);
  }, 15000);

  it("rejects a carpenter session", async () => {
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);

    await expect(deleteProject(sessionFor(carpenter), project.id)).rejects.toThrow("Not authorized");
  });

  it("refuses to delete a project that has phases", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const parent = await createTestProject();
    cleanupProjects.push(parent.id);
    const phase = await createProject(sessionFor(owner), { name: "Phase 1", address: "Test", parentProjectId: parent.id });

    await expect(deleteProject(sessionFor(owner), parent.id)).rejects.toThrow("blokke");

    await deleteTestProject(phase.id);
  });

  it("deletes extra-work case tags pointing at the project being deleted, without touching the case or its primary project", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const primary = await createTestProject();
    cleanupProjects.push(primary.id);
    const taggedAway = await createTestProject();

    const extraCase = await createExtraWorkCase(sessionFor(owner), {
      projectId: primary.id,
      title: "Spans into the project being deleted",
      tagProjectIds: [taggedAway.id],
    });

    try {
      await deleteProject(sessionFor(owner), taggedAway.id);

      expect(await db.select().from(projects).where(eq(projects.id, taggedAway.id))).toHaveLength(0);
      expect(await db.select().from(extraWorkCaseTags).where(eq(extraWorkCaseTags.extraWorkCaseId, extraCase.id))).toHaveLength(0);
      expect(await db.select().from(extraWorkCases).where(eq(extraWorkCases.id, extraCase.id))).toHaveLength(1);
    } finally {
      await db.delete(extraWorkCases).where(eq(extraWorkCases.id, extraCase.id));
    }
  });
});

describe("organization boundary", () => {
  async function createOrgBFixtures() {
    const [orgB] = await db.insert(organizations).values({ name: "Org B (projects.test)" }).returning();
    cleanupOrgs.push(orgB.id);
    const ownerB = await createTestUser({ role: "owner", organizationId: orgB.id });
    cleanupUsers.push(ownerB.id);
    const orgBProject = await createTestProject({ organizationId: orgB.id, name: "Org B Project" });
    cleanupProjects.push(orgBProject.id);
    return { orgB, ownerB, orgBProject };
  }

  it("never returns another organization's project to listProjects", async () => {
    const ownerA = await createTestUser({ role: "owner" });
    cleanupUsers.push(ownerA.id);
    const { orgBProject } = await createOrgBFixtures();

    const result = await listProjects(sessionFor(ownerA));
    expect(result.find((p) => p.id === orgBProject.id)).toBeUndefined();
  });

  it("throws for getProjectDetail across organizations even for an owner", async () => {
    const ownerA = await createTestUser({ role: "owner" });
    cleanupUsers.push(ownerA.id);
    const { orgBProject } = await createOrgBFixtures();

    await expect(getProjectDetail(sessionFor(ownerA), orgBProject.id)).rejects.toThrow();
  });

  it("never returns another organization's node to listAllProjectNodesForComparison", async () => {
    const ownerA = await createTestUser({ role: "owner" });
    cleanupUsers.push(ownerA.id);
    const { orgBProject } = await createOrgBFixtures();

    const result = await listAllProjectNodesForComparison(sessionFor(ownerA));
    expect(result.find((n) => n.id === orgBProject.id)).toBeUndefined();
  });

  it("refuses to delete another organization's project", async () => {
    const ownerA = await createTestUser({ role: "owner" });
    cleanupUsers.push(ownerA.id);
    const { orgBProject } = await createOrgBFixtures();

    await expect(deleteProject(sessionFor(ownerA), orgBProject.id)).rejects.toThrow("Project not found");
    expect(await db.select().from(projects).where(eq(projects.id, orgBProject.id))).toHaveLength(1);
  });

  it("refuses to create a sub-project under another organization's project", async () => {
    const ownerA = await createTestUser({ role: "owner" });
    cleanupUsers.push(ownerA.id);
    const { orgBProject } = await createOrgBFixtures();

    await expect(
      createProject(sessionFor(ownerA), { name: "Sneaky Etape", parentProjectId: orgBProject.id })
    ).rejects.toThrow("Overordnet projekt findes ikke");
  });

  it("refuses to create a project with another organization's customerId, and creates no row", async () => {
    const ownerA = await createTestUser({ role: "owner" });
    cleanupUsers.push(ownerA.id);
    const { orgB } = await createOrgBFixtures();
    const customerB = await createTestCustomer({ organizationId: orgB.id });
    cleanupCustomers.push(customerB.id);

    await expect(
      createProject(sessionFor(ownerA), { name: "x", address: "y", customerId: customerB.id })
    ).rejects.toThrow("Not authorized");

    const leaked = await db.select().from(projects).where(eq(projects.customerId, customerB.id));
    expect(leaked).toHaveLength(0);
  });

  it("refuses to update a project with another organization's customerAddressId, and leaves it unchanged", async () => {
    const ownerA = await createTestUser({ role: "owner" });
    cleanupUsers.push(ownerA.id);
    const projectA = await createTestProject();
    cleanupProjects.push(projectA.id);
    const { orgB, ownerB } = await createOrgBFixtures();
    const customerB = await createTestCustomer({ organizationId: orgB.id });
    cleanupCustomers.push(customerB.id);
    const addressB = await createCustomerAddress(sessionFor(ownerB), customerB.id, { address: "Org B Address" });

    await expect(
      updateProject(sessionFor(ownerA), projectA.id, {
        name: projectA.name,
        address: projectA.address,
        customerAddressId: addressB.id,
      })
    ).rejects.toThrow("Not authorized");

    const [reloaded] = await db.select().from(projects).where(eq(projects.id, projectA.id));
    expect(reloaded.customerAddressId).toBeNull();
  });

  it("refuses to assign an employee to another organization's project", async () => {
    const ownerA = await createTestUser({ role: "owner" });
    cleanupUsers.push(ownerA.id);
    const carpenterA = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenterA.id);
    const { orgBProject } = await createOrgBFixtures();

    await expect(assignEmployeeToProject(sessionFor(ownerA), orgBProject.id, carpenterA.id)).rejects.toThrow(
      "Project not found"
    );
  });

  it("refuses to assign another organization's user to an in-organization project", async () => {
    const ownerA = await createTestUser({ role: "owner" });
    cleanupUsers.push(ownerA.id);
    const projectA = await createTestProject();
    cleanupProjects.push(projectA.id);
    const { ownerB } = await createOrgBFixtures();

    await expect(assignEmployeeToProject(sessionFor(ownerA), projectA.id, ownerB.id)).rejects.toThrow("Not authorized");

    const leaked = await db
      .select()
      .from(projectAssignments)
      .where(and(eq(projectAssignments.projectId, projectA.id), eq(projectAssignments.userId, ownerB.id)));
    expect(leaked).toHaveLength(0);
  });

  it("refuses bulk-assigning another organization's user to an in-organization project", async () => {
    const ownerA = await createTestUser({ role: "owner" });
    cleanupUsers.push(ownerA.id);
    const carpenterA = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenterA.id);
    const projectA = await createTestProject();
    cleanupProjects.push(projectA.id);
    const { ownerB } = await createOrgBFixtures();

    await expect(
      bulkAssignEmployeesToProject(sessionFor(ownerA), projectA.id, [carpenterA.id, ownerB.id])
    ).rejects.toThrow("Not authorized");

    // Validates every id before writing any - a foreign id elsewhere in the
    // list must not leave the in-organization carpenter partially assigned.
    const leaked = await db
      .select()
      .from(projectAssignments)
      .where(and(eq(projectAssignments.projectId, projectA.id), eq(projectAssignments.userId, carpenterA.id)));
    expect(leaked).toHaveLength(0);
  });

  it("ensureProjectAssignment refuses another organization's user for an in-organization project", async () => {
    const ownerA = await createTestUser({ role: "owner" });
    cleanupUsers.push(ownerA.id);
    const projectA = await createTestProject();
    cleanupProjects.push(projectA.id);
    const { ownerB } = await createOrgBFixtures();

    await expect(ensureProjectAssignment(sessionFor(ownerA), projectA.id, ownerB.id)).rejects.toThrow("Not authorized");

    const leaked = await db
      .select()
      .from(projectAssignments)
      .where(and(eq(projectAssignments.projectId, projectA.id), eq(projectAssignments.userId, ownerB.id)));
    expect(leaked).toHaveLength(0);
  });
});

describe("project customer and address link", () => {
  const MISMATCH = "Adressen tilhører ikke den valgte kunde";

  async function setup() {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const session = sessionFor(owner);
    const customerA = await createTestCustomer({ organizationId: owner.organizationId });
    const customerB = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customerA.id, customerB.id);
    const addressA = await createCustomerAddress(session, customerA.id, { address: "A-vej 1" });
    const addressB = await createCustomerAddress(session, customerB.id, { address: "B-vej 1" });
    const project = await createTestProject({ organizationId: owner.organizationId });
    cleanupProjects.push(project.id);
    const base = { name: project.name, address: project.address };
    await updateProject(session, project.id, { ...base, customerId: customerA.id, customerAddressId: addressA.id });
    const link = async () => {
      const [row] = await db.select().from(projects).where(eq(projects.id, project.id));
      return [row.customerId, row.customerAddressId];
    };
    return { session, customerA, customerB, addressA, addressB, project, base, link };
  }

  it("unlinks the customer and address when both are explicitly null", async () => {
    const { session, project, base, link } = await setup();
    await updateProject(session, project.id, { ...base, customerId: null, customerAddressId: null });
    expect(await link()).toEqual([null, null]);
  });

  it("clears only the address when only the address is null", async () => {
    const { session, project, base, customerA, link } = await setup();
    await updateProject(session, project.id, { ...base, customerId: customerA.id, customerAddressId: null });
    expect(await link()).toEqual([customerA.id, null]);
  });

  it("keeps the link when neither field is supplied, or the same customer is resubmitted without an address", async () => {
    const { session, project, base, customerA, addressA, link } = await setup();
    await updateProject(session, project.id, base);
    expect(await link()).toEqual([customerA.id, addressA.id]);
    await updateProject(session, project.id, { ...base, customerId: customerA.id });
    expect(await link()).toEqual([customerA.id, addressA.id]);
  });

  it("drops the previous customer's address when the customer changes or is removed without a new address", async () => {
    const { session, project, base, customerA, customerB, addressA, link } = await setup();
    await updateProject(session, project.id, { ...base, customerId: customerB.id });
    expect(await link()).toEqual([customerB.id, null]);

    await updateProject(session, project.id, { ...base, customerId: customerA.id, customerAddressId: addressA.id });
    await updateProject(session, project.id, { ...base, customerId: null });
    expect(await link()).toEqual([null, null]);
  });

  it("rejects an update pairing a customer with another customer's address, and changes nothing", async () => {
    const { session, project, base, customerA, customerB, addressA, addressB, link } = await setup();
    const renamed = { ...base, name: "Omdøbt" };

    await expect(
      updateProject(session, project.id, { ...renamed, customerId: customerB.id, customerAddressId: addressA.id })
    ).rejects.toThrow(MISMATCH);
    // Checked against the stored customer when the caller doesn't supply one.
    await expect(updateProject(session, project.id, { ...renamed, customerAddressId: addressB.id })).rejects.toThrow(MISMATCH);
    await expect(
      updateProject(session, project.id, { ...renamed, customerId: null, customerAddressId: addressA.id })
    ).rejects.toThrow(MISMATCH);

    expect(await link()).toEqual([customerA.id, addressA.id]);
    const [row] = await db.select().from(projects).where(eq(projects.id, project.id));
    expect(row.name).toBe(project.name);
  });

  it("rejects creating a project with another customer's address, and creates no row", async () => {
    const { session, customerB, addressA } = await setup();
    await expect(
      createProject(session, { name: "x", address: "y", customerId: customerB.id, customerAddressId: addressA.id })
    ).rejects.toThrow(MISMATCH);
    expect(await db.select().from(projects).where(eq(projects.customerId, customerB.id))).toHaveLength(0);
  });
});
