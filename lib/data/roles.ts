import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { roles, rolePermissions, users } from "@/db/schema";
import type { AppSession } from "./session";
import type { PermissionKey } from "@/lib/permissions";

function requireOwner(session: AppSession) {
  if (session.user.role !== "owner") {
    throw new Error("Not authorized");
  }
}

/**
 * Same cross-organization-write risk this project's other lib/data files
 * guard against (see lib/data/projects.ts's requireProjectInOrganization):
 * without this, updateRole/deleteRole/assignRoleToUser would act on a
 * caller-supplied roleId that belongs to a different organization entirely.
 * "Role not found" rather than "Not authorized", matching the convention for
 * a primary-resource id (vs. a secondary id like userId, which gets
 * "Not authorized").
 */
async function requireRoleInOrganization(roleId: number, organizationId: number): Promise<void> {
  const [role] = await db
    .select({ id: roles.id })
    .from(roles)
    .where(and(eq(roles.id, roleId), eq(roles.organizationId, organizationId)))
    .limit(1);
  if (!role) throw new Error("Role not found");
}

async function requireUserInOrganization(userId: number, organizationId: number): Promise<void> {
  const [user] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.id, userId), eq(users.organizationId, organizationId)))
    .limit(1);
  if (!user) throw new Error("Not authorized");
}

export type Role = { id: number; organizationId: number; name: string; createdAt: Date };
export type RoleGrant = { key: string; scope: string | null };
export type RoleWithGrants = Role & { grants: RoleGrant[] };

type GrantInput = { key: PermissionKey; scope?: "all" | "own" }[];

async function replaceGrants(roleId: number, grants: GrantInput): Promise<void> {
  await db.delete(rolePermissions).where(eq(rolePermissions.roleId, roleId));
  if (grants.length === 0) return;
  await db.insert(rolePermissions).values(grants.map((g) => ({ roleId, permissionKey: g.key, scope: g.scope ?? null })));
}

async function loadGrants(roleId: number): Promise<RoleGrant[]> {
  const rows = await db
    .select({ key: rolePermissions.permissionKey, scope: rolePermissions.scope })
    .from(rolePermissions)
    .where(eq(rolePermissions.roleId, roleId));
  return rows;
}

export async function createRole(session: AppSession, input: { name: string; grants: GrantInput }): Promise<Role> {
  requireOwner(session);
  const [role] = await db
    .insert(roles)
    .values({ organizationId: session.user.organizationId, name: input.name })
    .returning();
  await replaceGrants(role.id, input.grants);
  return role;
}

/**
 * Always filtered by roles.organization_id, joined from rolePermissions'
 * roleId - never by rolePermissions.roleId alone - so one organization's
 * grants can never surface under another's roles, even though the join
 * table carries no organizationId column of its own (Review Focus).
 */
export async function listRoles(session: AppSession): Promise<RoleWithGrants[]> {
  requireOwner(session);
  const roleRows = await db.select().from(roles).where(eq(roles.organizationId, session.user.organizationId));
  if (roleRows.length === 0) return [];
  const roleIds = roleRows.map((r) => r.id);
  const grantRows = await db
    .select({ roleId: rolePermissions.roleId, key: rolePermissions.permissionKey, scope: rolePermissions.scope })
    .from(rolePermissions)
    .where(inArray(rolePermissions.roleId, roleIds));
  return roleRows.map((r) => ({
    ...r,
    grants: grantRows.filter((g) => g.roleId === r.id).map(({ key, scope }) => ({ key, scope })),
  }));
}

export async function updateRole(
  session: AppSession,
  roleId: number,
  input: { name?: string; grants?: GrantInput }
): Promise<RoleWithGrants> {
  requireOwner(session);
  await requireRoleInOrganization(roleId, session.user.organizationId);

  if (input.name !== undefined) {
    await db.update(roles).set({ name: input.name }).where(eq(roles.id, roleId));
  }
  // Replacing the full grant set, not merging - an update that omits a
  // previously-granted key revokes it, rather than only ever adding grants.
  if (input.grants !== undefined) {
    await replaceGrants(roleId, input.grants);
  }

  const [role] = await db.select().from(roles).where(eq(roles.id, roleId));
  return { ...role, grants: await loadGrants(roleId) };
}

/**
 * Deleting a role still assigned to one or more users must not leave a
 * dangling users.custom_role_id or crash the next request - every assigned
 * user is reset to null (the carpenter baseline) in the same call, rather
 * than erroring or leaving a FK pointing at a deleted row (Review Focus).
 */
export async function deleteRole(session: AppSession, roleId: number): Promise<void> {
  requireOwner(session);
  await requireRoleInOrganization(roleId, session.user.organizationId);

  await db.update(users).set({ customRoleId: null }).where(eq(users.customRoleId, roleId));
  await db.delete(rolePermissions).where(eq(rolePermissions.roleId, roleId));
  await db.delete(roles).where(eq(roles.id, roleId));
}

export async function assignRoleToUser(session: AppSession, userId: number, roleId: number | null): Promise<void> {
  requireOwner(session);
  await requireUserInOrganization(userId, session.user.organizationId);
  if (roleId !== null) {
    await requireRoleInOrganization(roleId, session.user.organizationId);
  }
  await db.update(users).set({ customRoleId: roleId }).where(eq(users.id, userId));
}

/**
 * Called from signup (createOrganizationWithOwner) and db/seed.ts, before
 * any session exists for the brand-new organization - no AppSession
 * parameter, same pre-auth shape as organizations.ts's deriveUsername.
 * Starting grants per preset are the owner's to configure after creation,
 * not pre-decided here - every seeded role starts with an empty grant set.
 */
export async function seedDefaultRoles(organizationId: number): Promise<void> {
  await db.insert(roles).values([
    { organizationId, name: "Projektleder" },
    { organizationId, name: "Bogholder" },
    { organizationId, name: "Lærling" },
  ]);
}
