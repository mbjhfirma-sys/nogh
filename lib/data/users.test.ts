import { describe, it, expect, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users, timeEntries, projectAssignments, organizations } from "@/db/schema";
import {
  createTestUser,
  createTestProject,
  deleteTestUser,
  deleteTestProject,
  deleteAllAssignmentsForProject,
} from "@/db/test-helpers";
import {
  listCarpenters,
  getCarpenter,
  setCarpenterArchived,
  createCarpenter,
  resetCarpenterPassword,
  updateCarpenterUsername,
  getEmployeeWeekHours,
  getMyWeekHours,
  getEmployeeProjects,
  getMyWelcomeStatus,
  markWelcomeSeen,
} from "./users";
import { verifyPassword } from "@/lib/password";
import type { AppSession } from "./session";

const cleanupUsers: number[] = [];
const cleanupProjects: number[] = [];
const cleanupEntries: number[] = [];
const cleanupOrgs: number[] = [];

afterEach(async () => {
  for (const id of cleanupEntries.splice(0)) await db.delete(timeEntries).where(eq(timeEntries.id, id));
  for (const id of cleanupProjects.splice(0)) await deleteTestProject(id);
  for (const id of cleanupUsers.splice(0)) await deleteTestUser(id);
  // Orgs last: users/projects above still reference their organization_id row until their own deletes above have committed.
  for (const id of cleanupOrgs.splice(0)) await db.delete(organizations).where(eq(organizations.id, id));
});

function ownerSession(user: { id: number; organizationId: number }): AppSession {
  return { user: { id: user.id, role: "owner", organizationId: user.organizationId } };
}
function carpenterSession(user: { id: number; organizationId: number }): AppSession {
  return { user: { id: user.id, role: "carpenter", organizationId: user.organizationId } };
}

describe("listCarpenters / getCarpenter", () => {
  it("rejects a carpenter session", async () => {
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    await expect(listCarpenters(carpenterSession(carpenter))).rejects.toThrow("Not authorized");
  });

  it("getCarpenter returns the carpenter and throws for an unknown id", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter", name: "Test Carpenter" });
    cleanupUsers.push(carpenter.id);

    const found = await getCarpenter(ownerSession(owner), carpenter.id);
    expect(found.name).toBe("Test Carpenter");

    await expect(getCarpenter(ownerSession(owner), 999999)).rejects.toThrow("Employee not found");
  });
});

describe("createCarpenter", () => {
  it("creates a carpenter with a hashed password and never returns the hash", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const username = `new_${Date.now()}`;

    const created = await createCarpenter(ownerSession(owner), {
      name: "Ny Tømrer",
      username,
      email: `${username}@example.dk`,
      password: "startpassword",
    });
    cleanupUsers.push(created.id);

    expect(created.role).toBe("carpenter");
    expect(created.username).toBe(username);
    expect(created.email).toBe(`${username}@example.dk`);
    expect(created).not.toHaveProperty("passwordHash");

    const [row] = await db.select().from(users).where(eq(users.id, created.id));
    expect(row.passwordHash).not.toBe("startpassword");
    expect(await verifyPassword("startpassword", row.passwordHash)).toBe(true);
  });

  it("normalizes the username (case-insensitive, trimmed) and rejects a duplicate", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const base = `dup_${Date.now()}`;

    const first = await createCarpenter(ownerSession(owner), {
      name: "First",
      username: `  ${base.toUpperCase()}  `,
      email: `${base}@example.dk`,
      password: "password1",
    });
    cleanupUsers.push(first.id);
    expect(first.username).toBe(base);

    await expect(
      createCarpenter(ownerSession(owner), {
        name: "Second",
        username: base.toUpperCase(),
        email: `second_${base}@example.dk`,
        password: "password2",
      })
    ).rejects.toThrow("Brugernavn er allerede i brug");
  });

  it("rejects an invalid username", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);

    await expect(
      createCarpenter(ownerSession(owner), { name: "X", username: "ab", email: `invalid1_${Date.now()}@example.dk`, password: "password" })
    ).rejects.toThrow();
    await expect(
      createCarpenter(ownerSession(owner), { name: "X", username: "has space", email: `invalid2_${Date.now()}@example.dk`, password: "password" })
    ).rejects.toThrow();
  });

  it("requires an email, so the new carpenter can actually log in", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);

    await expect(
      createCarpenter(ownerSession(owner), { name: "X", username: `noemail_${Date.now()}`, email: "", password: "password" })
    ).rejects.toThrow();
  });

  it("normalizes the email (trimmed, lowercased) and rejects a duplicate, even differing only by case", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const base = `email_dup_${Date.now()}`;

    const first = await createCarpenter(ownerSession(owner), {
      name: "First",
      username: `${base}_a`,
      email: `  ${base.toUpperCase()}@Example.DK  `,
      password: "password1",
    });
    cleanupUsers.push(first.id);
    expect(first.email).toBe(`${base}@example.dk`);

    await expect(
      createCarpenter(ownerSession(owner), {
        name: "Second",
        username: `${base}_b`,
        email: `${base}@EXAMPLE.dk`,
        password: "password2",
      })
    ).rejects.toThrow("allerede i brug");
  });

  it("rejects a carpenter session", async () => {
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);

    await expect(
      createCarpenter(carpenterSession(carpenter), {
        name: "X",
        username: `x_${Date.now()}`,
        email: `x_${Date.now()}@example.dk`,
        password: "password",
      })
    ).rejects.toThrow("Not authorized");
  });
});

describe("resetCarpenterPassword", () => {
  it("lets the owner replace a carpenter's password", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);

    await resetCarpenterPassword(ownerSession(owner), carpenter.id, "brand-new-password");

    const [row] = await db.select().from(users).where(eq(users.id, carpenter.id));
    expect(await verifyPassword("brand-new-password", row.passwordHash)).toBe(true);
  });

  it("rejects a carpenter session, including resetting their own or another carpenter's password", async () => {
    const carpenterA = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenterA.id);
    const carpenterB = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenterB.id);

    await expect(resetCarpenterPassword(carpenterSession(carpenterA), carpenterB.id, "x")).rejects.toThrow("Not authorized");
    await expect(resetCarpenterPassword(carpenterSession(carpenterA), carpenterA.id, "x")).rejects.toThrow("Not authorized");
  });

  it("rejects resetting the owner's own account through this path", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);

    await expect(resetCarpenterPassword(ownerSession(owner), owner.id, "new-password")).rejects.toThrow("Employee not found");
  });
});

describe("updateCarpenterUsername", () => {
  it("lets the owner rename a carpenter's username (normalized: trimmed, lowercased)", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const newUsername = `renamed_${Date.now()}`;

    const updated = await updateCarpenterUsername(ownerSession(owner), carpenter.id, `  ${newUsername.toUpperCase()}  `);
    expect(updated.username).toBe(newUsername);

    const [row] = await db.select().from(users).where(eq(users.id, carpenter.id));
    expect(row.username).toBe(newUsername);
  });

  it("allows saving the same username back unchanged (doesn't collide with itself)", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);

    const updated = await updateCarpenterUsername(ownerSession(owner), carpenter.id, carpenter.username);
    expect(updated.username).toBe(carpenter.username);
  });

  it("rejects a duplicate username already used by someone else", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenterA = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenterA.id);
    const carpenterB = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenterB.id);

    await expect(updateCarpenterUsername(ownerSession(owner), carpenterA.id, carpenterB.username)).rejects.toThrow(
      "allerede i brug"
    );
  });

  it("rejects an invalid username", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);

    await expect(updateCarpenterUsername(ownerSession(owner), carpenter.id, "ab")).rejects.toThrow();
    await expect(updateCarpenterUsername(ownerSession(owner), carpenter.id, "has space")).rejects.toThrow();
  });

  it("rejects a carpenter session, including renaming their own or another carpenter's username", async () => {
    const carpenterA = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenterA.id);
    const carpenterB = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenterB.id);

    await expect(updateCarpenterUsername(carpenterSession(carpenterA), carpenterB.id, "x_new_name")).rejects.toThrow(
      "Not authorized"
    );
    await expect(updateCarpenterUsername(carpenterSession(carpenterA), carpenterA.id, "x_new_name")).rejects.toThrow(
      "Not authorized"
    );
  });

  it("rejects renaming the owner's own account through this path", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);

    await expect(updateCarpenterUsername(ownerSession(owner), owner.id, "new_owner_name")).rejects.toThrow(
      "Employee not found"
    );
  });
});

describe("getEmployeeWeekHours", () => {
  it("sums closed work entries per weekday and totals them", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);

    const weekStart = "2026-09-07"; // a Monday
    const mondayStart = new Date("2026-09-07T07:00:00Z");
    const mondayEnd = new Date("2026-09-07T15:00:00Z");
    const [entry] = await db
      .insert(timeEntries)
      .values({
        organizationId: project.organizationId,
        userId: carpenter.id,
        projectId: project.id,
        type: "work",
        startedAt: mondayStart,
        endedAt: mondayEnd,
      })
      .returning();
    cleanupEntries.push(entry.id);

    const result = await getEmployeeWeekHours(ownerSession(owner), carpenter.id, weekStart);
    expect(result.days[0].label).toBe("Mandag");
    expect(result.days[0].totalMinutes).toBe(480);
    expect(result.totalMinutes).toBe(480);
  });

  it("rejects a carpenter session", async () => {
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    await expect(
      getEmployeeWeekHours(carpenterSession(carpenter), carpenter.id, "2026-09-07")
    ).rejects.toThrow("Not authorized");
  });

  it("counts an entry started just after Copenhagen midnight on the week's first day, even though that instant is still the previous day in UTC", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject();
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
    cleanupEntries.push(entry.id);

    const result = await getEmployeeWeekHours(ownerSession(owner), carpenter.id, weekStart);
    expect(result.days[0].label).toBe("Mandag");
    expect(result.days[0].totalMinutes).toBe(30);
    expect(result.totalMinutes).toBe(30);
  });
});

describe("getEmployeeWeekHours weekend coverage", () => {
  it("includes a Sunday entry in both its own day bucket and the week's total, instead of silently dropping it", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);

    const weekStart = "2026-09-07"; // a Monday; Sunday is 2026-09-13
    const [entry] = await db
      .insert(timeEntries)
      .values({
        organizationId: project.organizationId,
        userId: carpenter.id,
        projectId: project.id,
        type: "work",
        startedAt: new Date("2026-09-13T07:00:00Z"),
        endedAt: new Date("2026-09-13T11:00:00Z"),
      })
      .returning();
    cleanupEntries.push(entry.id);

    const result = await getEmployeeWeekHours(ownerSession(owner), carpenter.id, weekStart);
    expect(result.days).toHaveLength(7);
    expect(result.days[6].label).toBe("Søndag");
    expect(result.days[6].totalMinutes).toBe(240);
    expect(result.totalMinutes).toBe(240);
  });
});

describe("getMyWeekHours", () => {
  it("returns the caller's own hours regardless of role", async () => {
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);

    const weekStart = "2026-09-07"; // a Monday
    const [entry] = await db
      .insert(timeEntries)
      .values({
        organizationId: project.organizationId,
        userId: carpenter.id,
        projectId: project.id,
        type: "work",
        startedAt: new Date("2026-09-07T07:00:00Z"),
        endedAt: new Date("2026-09-07T15:00:00Z"),
      })
      .returning();
    cleanupEntries.push(entry.id);

    const result = await getMyWeekHours(carpenterSession(carpenter), weekStart);
    expect(result.days[0].label).toBe("Mandag");
    expect(result.days[0].totalMinutes).toBe(480);
    expect(result.totalMinutes).toBe(480);
  });
});

describe("getMyWelcomeStatus / markWelcomeSeen", () => {
  it("is unseen for a new user, then seen after marking, for either role", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);

    expect((await getMyWelcomeStatus(ownerSession(owner))).hasSeenWelcome).toBe(false);
    expect((await getMyWelcomeStatus(carpenterSession(carpenter))).hasSeenWelcome).toBe(false);

    await markWelcomeSeen(ownerSession(owner));
    expect((await getMyWelcomeStatus(ownerSession(owner))).hasSeenWelcome).toBe(true);
    // Marking the owner's own dialog seen must not affect the carpenter's.
    expect((await getMyWelcomeStatus(carpenterSession(carpenter))).hasSeenWelcome).toBe(false);
  });
});

describe("getEmployeeProjects", () => {
  it("returns only projects the employee is assigned to", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const assignedProject = await createTestProject({ name: "Assigned" });
    cleanupProjects.push(assignedProject.id);
    const unassignedProject = await createTestProject({ name: "Unassigned" });
    cleanupProjects.push(unassignedProject.id);

    await db.insert(projectAssignments).values({
      organizationId: assignedProject.organizationId,
      projectId: assignedProject.id,
      userId: carpenter.id,
    });

    const result = await getEmployeeProjects(ownerSession(owner), carpenter.id);
    expect(result.some((p) => p.name === "Assigned")).toBe(true);
    expect(result.some((p) => p.name === "Unassigned")).toBe(false);

    await deleteAllAssignmentsForProject(assignedProject.id);
  });
});

describe("organization boundary", () => {
  async function createOrgBFixtures() {
    const [orgB] = await db.insert(organizations).values({ name: "Org B (users.test)" }).returning();
    cleanupOrgs.push(orgB.id);
    const ownerB = await createTestUser({ role: "owner", organizationId: orgB.id });
    cleanupUsers.push(ownerB.id);
    const carpenterB = await createTestUser({ role: "carpenter", organizationId: orgB.id });
    cleanupUsers.push(carpenterB.id);
    return { orgB, ownerB, carpenterB };
  }

  it("never returns another organization's carpenter from listCarpenters, even an archived one with includeArchived set", async () => {
    const ownerA = await createTestUser({ role: "owner" });
    cleanupUsers.push(ownerA.id);
    const { carpenterB } = await createOrgBFixtures();
    await db.update(users).set({ archivedAt: new Date() }).where(eq(users.id, carpenterB.id));

    const result = await listCarpenters(ownerSession(ownerA), { includeArchived: true });
    expect(result.find((c) => c.id === carpenterB.id)).toBeUndefined();
  });

  it("throws for getCarpenter across organizations even for an owner", async () => {
    const ownerA = await createTestUser({ role: "owner" });
    cleanupUsers.push(ownerA.id);
    const { carpenterB } = await createOrgBFixtures();

    await expect(getCarpenter(ownerSession(ownerA), carpenterB.id)).rejects.toThrow("Employee not found");
  });

  it("refuses to archive another organization's carpenter", async () => {
    const ownerA = await createTestUser({ role: "owner" });
    cleanupUsers.push(ownerA.id);
    const { carpenterB } = await createOrgBFixtures();

    await expect(setCarpenterArchived(ownerSession(ownerA), carpenterB.id, true)).rejects.toThrow("Employee not found");
    const [row] = await db.select({ archivedAt: users.archivedAt }).from(users).where(eq(users.id, carpenterB.id));
    expect(row.archivedAt).toBeNull();
  });

  it("refuses to reset another organization's carpenter's password", async () => {
    const ownerA = await createTestUser({ role: "owner" });
    cleanupUsers.push(ownerA.id);
    const { carpenterB } = await createOrgBFixtures();

    await expect(resetCarpenterPassword(ownerSession(ownerA), carpenterB.id, "new-password")).rejects.toThrow(
      "Employee not found"
    );
  });

  it("refuses to read another organization's carpenter's week hours", async () => {
    const ownerA = await createTestUser({ role: "owner" });
    cleanupUsers.push(ownerA.id);
    const { carpenterB } = await createOrgBFixtures();

    await expect(getEmployeeWeekHours(ownerSession(ownerA), carpenterB.id, "2026-09-07")).rejects.toThrow(
      "Employee not found"
    );
  });

  it("never returns another organization's project from getEmployeeProjects", async () => {
    const ownerA = await createTestUser({ role: "owner" });
    cleanupUsers.push(ownerA.id);
    const { carpenterB } = await createOrgBFixtures();
    const orgBProject = await createTestProject({ organizationId: carpenterB.organizationId, name: "Org B Project" });
    cleanupProjects.push(orgBProject.id);
    await db.insert(projectAssignments).values({
      organizationId: orgBProject.organizationId,
      projectId: orgBProject.id,
      userId: carpenterB.id,
    });

    const result = await getEmployeeProjects(ownerSession(ownerA), carpenterB.id);
    expect(result.find((p) => p.id === orgBProject.id)).toBeUndefined();

    await deleteAllAssignmentsForProject(orgBProject.id);
  });

  it("allows createCarpenter to use the same username in two different organizations, but still rejects a duplicate within one", async () => {
    const ownerA = await createTestUser({ role: "owner" });
    cleanupUsers.push(ownerA.id);
    const { ownerB } = await createOrgBFixtures();
    const username = `cross_org_${Date.now()}`;

    const carpA = await createCarpenter(ownerSession(ownerA), { name: "A", username, email: `${username}_a@example.dk`, password: "password1" });
    cleanupUsers.push(carpA.id);
    const carpB = await createCarpenter(ownerSession(ownerB), { name: "B", username, email: `${username}_b@example.dk`, password: "password2" });
    cleanupUsers.push(carpB.id);
    expect(carpA.username).toBe(username);
    expect(carpB.username).toBe(username);

    await expect(
      createCarpenter(ownerSession(ownerA), { name: "A2", username, email: `${username}_a2@example.dk`, password: "password3" })
    ).rejects.toThrow("Brugernavn er allerede i brug");
  });

  it("allows updateCarpenterUsername to rename into a username already used by a carpenter in a different organization", async () => {
    const ownerA = await createTestUser({ role: "owner" });
    cleanupUsers.push(ownerA.id);
    const carpenterA = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenterA.id);
    const { ownerB } = await createOrgBFixtures();
    const sharedUsername = `cross_org_rename_${Date.now()}`;
    const carpB = await createCarpenter(ownerSession(ownerB), {
      name: "B",
      username: sharedUsername,
      email: `${sharedUsername}@example.dk`,
      password: "password",
    });
    cleanupUsers.push(carpB.id);

    const updated = await updateCarpenterUsername(ownerSession(ownerA), carpenterA.id, sharedUsername);
    expect(updated.username).toBe(sharedUsername);
  });
});
