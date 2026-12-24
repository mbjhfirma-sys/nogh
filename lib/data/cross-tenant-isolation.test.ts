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
} from "@/db/schema";
import { createTestUser, createTestProject, deleteTestUser, deleteTestProject, deleteAllAssignmentsForProject } from "@/db/test-helpers";
import type { AppSession } from "./session";

import { getActiveProjectsWithProgress } from "./dashboard";
import { listProjects } from "./projects";
import { listCarpenters } from "./users";
import { listMaterialRequests } from "./materials";
import { listAllOpenExtraWorkCases } from "./extra-work";
import { listConversationsForOwner } from "./messages";
import { listExternalContacts } from "./external-contacts";
import { getTodayTeamStatus } from "./time-entries";
import { moveScheduleEntry } from "./schedule";
import { reorderTasks } from "./tasks";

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

  return { org, owner, carpenter1, carpenter2, project, entry, extraWorkCase, materialRequest, message, externalContact, scheduleEntry, task };
}

async function teardownOrg(fx: OrgFixtures) {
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
});
