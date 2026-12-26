import { describe, it, expect, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { organizations, users } from "@/db/schema";
import { createTestUser, deleteTestUser } from "@/db/test-helpers";
import { roles } from "@/db/schema";
import { createRole, listRoles, updateRole, deleteRole, assignRoleToUser, seedDefaultRoles } from "./roles";
import { createOrganizationWithOwner } from "./organizations";
import type { AppSession } from "./session";

const cleanupUsers: number[] = [];
const cleanupOrgs: number[] = [];

afterEach(async () => {
  for (const id of cleanupUsers.splice(0)) await deleteTestUser(id);
  const orgIds = cleanupOrgs.splice(0);
  // Roles before organizations - roles.organization_id has no onDelete
  // cascade (role_permissions does cascade from roles, so deleting the role
  // row is enough to take its grants with it).
  for (const id of orgIds) await db.delete(roles).where(eq(roles.organizationId, id));
  for (const id of orgIds) await db.delete(organizations).where(eq(organizations.id, id));
});

async function createOrg(name: string) {
  const [org] = await db.insert(organizations).values({ name }).returning();
  cleanupOrgs.push(org.id);
  return org;
}

function ownerSession(user: { id: number; organizationId: number }): AppSession {
  return { user: { id: user.id, role: "owner", organizationId: user.organizationId } };
}
function carpenterSession(user: { id: number; organizationId: number }): AppSession {
  return { user: { id: user.id, role: "carpenter", organizationId: user.organizationId } };
}

describe("role CRUD", () => {
  it("createRole + listRoles round-trip: created role appears with its grants", async () => {
    const org = await createOrg("Roles Test Org A");
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    cleanupUsers.push(owner.id);
    const session = ownerSession(owner);

    await createRole(session, { name: "Projektleder", grants: [{ key: "economy.view" }, { key: "assignments.manage", scope: "all" }] });

    const roleList = await listRoles(session);
    expect(roleList).toHaveLength(1);
    expect(roleList[0].name).toBe("Projektleder");
    expect(roleList[0].grants).toEqual(
      expect.arrayContaining([
        { key: "economy.view", scope: null },
        { key: "assignments.manage", scope: "all" },
      ])
    );
  });

  it("updateRole replaces grants wholesale (old grant gone, new grant present)", async () => {
    const org = await createOrg("Roles Test Org B");
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    cleanupUsers.push(owner.id);
    const session = ownerSession(owner);

    const role = await createRole(session, { name: "Bogholder", grants: [{ key: "economy.view" }] });
    const updated = await updateRole(session, role.id, { grants: [{ key: "hours.approve", scope: "all" }] });

    expect(updated.grants).toEqual([{ key: "hours.approve", scope: "all" }]);
  });

  it("deleteRole removes the role AND nulls custom_role_id on every user who had it assigned", async () => {
    const org = await createOrg("Roles Test Org C");
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    const carpenter = await createTestUser({ role: "carpenter", organizationId: org.id });
    cleanupUsers.push(owner.id, carpenter.id);
    const session = ownerSession(owner);

    const role = await createRole(session, { name: "Lærling", grants: [] });
    await assignRoleToUser(session, carpenter.id, role.id);

    await deleteRole(session, role.id);

    const [after] = await db.select({ customRoleId: users.customRoleId }).from(users).where(eq(users.id, carpenter.id));
    expect(after.customRoleId).toBeNull();
    expect(await listRoles(session)).toHaveLength(0);
  });

  it("a non-owner session is rejected by every exported function", async () => {
    const org = await createOrg("Roles Test Org D");
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    const carpenter = await createTestUser({ role: "carpenter", organizationId: org.id });
    cleanupUsers.push(owner.id, carpenter.id);
    const ownerSess = ownerSession(owner);
    const carpSess = carpenterSession(carpenter);

    const role = await createRole(ownerSess, { name: "Testrolle", grants: [] });

    await expect(createRole(carpSess, { name: "X", grants: [] })).rejects.toThrow("Not authorized");
    await expect(listRoles(carpSess)).rejects.toThrow("Not authorized");
    await expect(updateRole(carpSess, role.id, { name: "Y" })).rejects.toThrow("Not authorized");
    await expect(deleteRole(carpSess, role.id)).rejects.toThrow("Not authorized");
    await expect(assignRoleToUser(carpSess, carpenter.id, role.id)).rejects.toThrow("Not authorized");
  });

  it("organization A's listRoles never includes organization B's roles, even with identically-named roles", async () => {
    const orgA = await createOrg("Roles Test Org E1");
    const orgB = await createOrg("Roles Test Org E2");
    const ownerA = await createTestUser({ role: "owner", organizationId: orgA.id });
    const ownerB = await createTestUser({ role: "owner", organizationId: orgB.id });
    cleanupUsers.push(ownerA.id, ownerB.id);

    await createRole(ownerSession(ownerA), { name: "Samme Navn", grants: [] });
    await createRole(ownerSession(ownerB), { name: "Samme Navn", grants: [] });

    const rolesA = await listRoles(ownerSession(ownerA));
    const rolesB = await listRoles(ownerSession(ownerB));
    expect(rolesA).toHaveLength(1);
    expect(rolesB).toHaveLength(1);
    expect(rolesA[0].id).not.toBe(rolesB[0].id);
  });

  it("seedDefaultRoles(organizationId) creates exactly 3 roles named Projektleder, Bogholder, Lærling scoped to that org", async () => {
    const org = await createOrg("Roles Test Org F");
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    cleanupUsers.push(owner.id);

    await seedDefaultRoles(org.id);

    const roleList = await listRoles(ownerSession(owner));
    expect(roleList.map((r) => r.name).sort()).toEqual(["Bogholder", "Lærling", "Projektleder"]);
    expect(roleList.every((r) => r.organizationId === org.id)).toBe(true);
  });

  it("a new organization created via signup gets the three preset roles", async () => {
    const suffix = Math.random().toString(36).slice(2, 10);
    const { organization, user } = await createOrganizationWithOwner({
      companyName: `Roles Signup Test ${suffix}`,
      ownerName: "Signup Owner",
      ownerEmail: `roles-signup-${suffix}@example.com`,
      ownerPassword: "test-password",
    });
    cleanupUsers.push(user.id);
    cleanupOrgs.push(organization.id);

    const roleList = await listRoles(ownerSession({ id: user.id, organizationId: organization.id }));
    expect(roleList.map((r) => r.name).sort()).toEqual(["Bogholder", "Lærling", "Projektleder"]);
  });
});
