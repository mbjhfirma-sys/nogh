import { describe, it, expect, afterEach } from "vitest";
import {
  createTestUser,
  createTestProject,
  deleteTestUser,
  deleteTestProject,
  deleteAllAssignmentsForProject,
  deleteAllMaterialRequestsForProject,
} from "@/db/test-helpers";
import { projectAssignments } from "@/db/schema";
import { db } from "@/db";
import { requestMaterial, decideMaterialRequest } from "./materials";
import { getNotifications, getCarpenterNotifications, markNotificationsRead } from "./notifications";
import { createScheduleEntry, deleteScheduleEntry } from "./schedule";
import { sendMessage, getOwnerContact } from "./messages";
import { eq } from "drizzle-orm";
import { messages, organizations, users, projects } from "@/db/schema";
import { copenhagenDateString } from "@/lib/time";
import type { AppSession } from "./session";

const cleanupUsers: number[] = [];
const cleanupProjects: number[] = [];
const cleanupOrgs: number[] = [];

afterEach(async () => {
  const projectIds = cleanupProjects.splice(0);
  const userIds = cleanupUsers.splice(0);
  const orgIds = cleanupOrgs.splice(0);
  await Promise.all(projectIds.map(deleteAllMaterialRequestsForProject));
  await Promise.all(projectIds.map(deleteAllAssignmentsForProject));
  await Promise.all(projectIds.map(deleteTestProject));
  await Promise.all(userIds.map(deleteTestUser));
  // Orgs last: users/projects above still reference their organization_id
  // row until their own deletes above have committed.
  await Promise.all(orgIds.map((id) => db.delete(organizations).where(eq(organizations.id, id))));
});

function sessionFor(user: { id: number; role: "owner" | "carpenter"; organizationId: number }): AppSession {
  return { user: { id: user.id, role: user.role, organizationId: user.organizationId } };
}

/** Mirrors notifications.ts's own private tomorrowISO so tests agree with it on what "tomorrow" means. */
function tomorrowDateString(): string {
  const d = new Date(copenhagenDateString(new Date()) + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

describe("getNotifications", () => {
  it("surfaces a pending material request, pointing at /materialer", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);
    await db.insert(projectAssignments).values({ projectId: project.id, userId: carpenter.id, organizationId: project.organizationId });

    const request = await requestMaterial(sessionFor(carpenter), project.id, {
      item: "Skruer",
      quantity: "2 bokse",
      urgency: "urgent",
    });

    const notifications = await getNotifications(sessionFor(owner));
    const note = notifications.find((n) => n.id === `material-${request.id}`);

    expect(note).toBeDefined();
    expect(note!.kind).toBe("material_pending");
    expect(note!.href).toBe("/materialer");
    expect(note!.message).toContain("Skruer");
    expect(note!.message).toContain("haster");
    expect(note!.actorName).toBe(carpenter.name);
    // The actor's name renders separately (bold, next to an avatar) - it must
    // not also be baked into the message text, or the UI would show it twice.
    expect(note!.message).not.toContain(carpenter.name);
  });

  it("starts unread and flips to read once markNotificationsRead runs", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);
    await db.insert(projectAssignments).values({ projectId: project.id, userId: carpenter.id, organizationId: project.organizationId });

    const request = await requestMaterial(sessionFor(carpenter), project.id, { item: "Søm", quantity: "1 kasse" });
    const session = sessionFor(owner);

    const before = await getNotifications(session);
    expect(before.find((n) => n.id === `material-${request.id}`)!.read).toBe(false);

    await markNotificationsRead(session);

    const after = await getNotifications(session);
    expect(after.find((n) => n.id === `material-${request.id}`)!.read).toBe(true);
  });
});

describe("getCarpenterNotifications", () => {
  it("surfaces a message from the owner, excluding the carpenter's own messages", async () => {
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);

    // getOwnerContact makes no promise about which owner it resolves to when
    // more than one exists (the dev DB may already have a real seeded one
    // alongside any test owner) - same accepted limitation messages.test.ts
    // documents. Use whichever it actually returns.
    const ownerContact = await getOwnerContact(sessionFor(carpenter));
    expect(ownerContact).not.toBeNull();
    const owner = ownerContact!;
    // getOwnerContact's return type carries no organizationId - look up the
    // resolved owner's real row so the session below reflects whichever
    // organization that owner actually belongs to.
    const [ownerRow] = await db.select({ organizationId: users.organizationId }).from(users).where(eq(users.id, owner.id));

    const fromOwner = await sendMessage(
      { user: { id: owner.id, role: "owner", organizationId: ownerRow.organizationId } },
      { type: "direct", recipientUserId: carpenter.id, body: "Husk værktøj" }
    );
    const fromCarpenter = await sendMessage(sessionFor(carpenter), { type: "direct", recipientUserId: owner.id, body: "Okay!" });

    try {
      const notifications = await getCarpenterNotifications(sessionFor(carpenter));
      const fromOwnerNote = notifications.find((n) => n.id === `message-${fromOwner.id}`);
      expect(fromOwnerNote).toBeDefined();
      expect(fromOwnerNote!.actorName).toBe(owner.name);
      expect(fromOwnerNote!.message).toBe("sendte dig en besked.");
      expect(notifications.some((n) => n.id === `message-${fromCarpenter.id}`)).toBe(false);
    } finally {
      await db.delete(messages).where(eq(messages.id, fromOwner.id));
      await db.delete(messages).where(eq(messages.id, fromCarpenter.id));
    }
  });

  it("surfaces a decision on the carpenter's own material request, but not while still pending", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);
    await db.insert(projectAssignments).values({ projectId: project.id, userId: carpenter.id, organizationId: project.organizationId });

    const request = await requestMaterial(sessionFor(carpenter), project.id, { item: "Hammer", quantity: "1 stk" });

    const beforeDecision = await getCarpenterNotifications(sessionFor(carpenter));
    expect(beforeDecision.find((n) => n.id === `material-decided-${request.id}`)).toBeUndefined();

    await decideMaterialRequest(sessionFor(owner), request.id, "approved");

    const afterDecision = await getCarpenterNotifications(sessionFor(carpenter));
    const note = afterDecision.find((n) => n.id === `material-decided-${request.id}`);
    expect(note).toBeDefined();
    expect(note!.message).toBe("Din anmodning om Hammer blev godkendt.");
  });

  it("surfaces the owner scheduling the carpenter onto a project", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);

    const entry = await createScheduleEntry(sessionFor(owner), {
      projectId: project.id,
      userId: carpenter.id,
      date: "2026-09-07",
      startTime: "07:00",
      endTime: "15:00",
    });

    const notifications = await getCarpenterNotifications(sessionFor(carpenter));
    // The notification id is schedule-<scheduleActivity row id>, a different
    // id space than the schedule_entries row (entry.id) that created it.
    const note = notifications.find((n) => n.kind === "schedule");
    expect(note).toBeDefined();
    expect(note!.actorName).toBe(owner.name);
    expect(note!.message).toContain(project.name);
    expect(note!.href).toBe("/mit-kalender");

    await deleteScheduleEntry(sessionFor(owner), entry.id);
  });
});

describe("organization boundary", () => {
  it("never surfaces another organization's project-starting notification in getNotifications", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);

    const [orgB] = await db.insert(organizations).values({ name: "Org B (notifications.test)" }).returning();
    cleanupOrgs.push(orgB.id);
    // Inserted directly via db (not createTestProject, which has no
    // startDate override) so this test proves lib/data enforces the
    // boundary rather than depending on the fixture helper.
    const [projectB] = await db
      .insert(projects)
      .values({
        organizationId: orgB.id,
        name: "Org B Starting Project",
        address: "Org B Address 1",
        startDate: tomorrowDateString(),
      })
      .returning();
    cleanupProjects.push(projectB.id);

    const notifications = await getNotifications(sessionFor(owner));
    expect(notifications.find((n) => n.id === `starting-${projectB.id}`)).toBeUndefined();
  });

  it("markNotificationsRead only ever touches the caller's own row, even with another organization's user in play", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);

    const [orgB] = await db.insert(organizations).values({ name: "Org B (notifications.test)" }).returning();
    cleanupOrgs.push(orgB.id);
    const ownerB = await createTestUser({ role: "owner", organizationId: orgB.id });
    cleanupUsers.push(ownerB.id);

    await markNotificationsRead(sessionFor(owner));

    const [rowA] = await db.select().from(users).where(eq(users.id, owner.id));
    const [rowB] = await db.select().from(users).where(eq(users.id, ownerB.id));
    expect(rowA.notificationsReadAt).not.toBeNull();
    expect(rowB.notificationsReadAt).toBeNull();
  });
});
