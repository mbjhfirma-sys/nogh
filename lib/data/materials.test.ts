import { describe, it, expect, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import {
  createTestUser,
  createTestProject,
  deleteTestUser,
  deleteTestProject,
  deleteAllAssignmentsForProject,
  deleteAllMaterialRequestsForProject,
} from "@/db/test-helpers";
import { materialRequests, organizations, projectAssignments } from "@/db/schema";
import { db } from "@/db";
import {
  requestMaterial,
  listProjectMaterialRequests,
  listMaterialRequests,
  getMyMaterialRequests,
  decideMaterialRequest,
  markMaterialRequestFulfilled,
  getPendingMaterialRequestCount,
  getMaterialRequestStats,
  updateMaterialRequest,
  deleteMaterialRequest,
  setMaterialRequestCatalogItem,
} from "./materials";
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

async function assignedCarpenterAndProject() {
  const carpenter = await createTestUser({ role: "carpenter" });
  cleanupUsers.push(carpenter.id);
  const project = await createTestProject();
  cleanupProjects.push(project.id);
  await db.insert(projectAssignments).values({ projectId: project.id, userId: carpenter.id, organizationId: project.organizationId });
  return { carpenter, project };
}

describe("requestMaterial", () => {
  it("lets an assigned carpenter create a pending request", async () => {
    const { carpenter, project } = await assignedCarpenterAndProject();

    const request = await requestMaterial(sessionFor(carpenter), project.id, { item: "45x195 mm reglar", quantity: "20 stk" });

    expect(request.status).toBe("pending");
    expect(request.item).toBe("45x195 mm reglar");
    expect(request.urgency).toBe("normal");
  });

  it("rejects a carpenter who isn't assigned to the project", async () => {
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const project = await createTestProject();
    cleanupProjects.push(project.id);

    await expect(requestMaterial(sessionFor(carpenter), project.id, { item: "Skruer", quantity: "1 boks" })).rejects.toThrow(
      "Not authorized"
    );
  });
});

describe("listProjectMaterialRequests", () => {
  it("returns requests for that project with the requester's name", async () => {
    const { carpenter, project } = await assignedCarpenterAndProject();
    await requestMaterial(sessionFor(carpenter), project.id, { item: "Cement", quantity: "5 sække" });

    const rows = await listProjectMaterialRequests(sessionFor(carpenter), project.id);
    expect(rows).toHaveLength(1);
    expect(rows[0].requestedByName).toBe(carpenter.name);
    expect(rows[0].item).toBe("Cement");
  });
});

describe("listMaterialRequests", () => {
  it("returns requests across all projects for an owner, optionally filtered by status", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const { carpenter, project } = await assignedCarpenterAndProject();
    const request = await requestMaterial(sessionFor(carpenter), project.id, { item: "Maling", quantity: "10 liter", urgency: "urgent" });

    const all = await listMaterialRequests(sessionFor(owner));
    expect(all.some((r) => r.id === request.id && r.projectName === project.name)).toBe(true);

    const pendingOnly = await listMaterialRequests(sessionFor(owner), "pending");
    expect(pendingOnly.some((r) => r.id === request.id)).toBe(true);

    const approvedOnly = await listMaterialRequests(sessionFor(owner), "approved");
    expect(approvedOnly.some((r) => r.id === request.id)).toBe(false);
  });

  it("rejects a carpenter session", async () => {
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);

    await expect(listMaterialRequests(sessionFor(carpenter))).rejects.toThrow("Not authorized");
  });
});

describe("getMyMaterialRequests", () => {
  it("returns only the caller's own requests, across all of their projects, with project names attached", async () => {
    const { carpenter, project } = await assignedCarpenterAndProject();
    const otherCarpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(otherCarpenter.id);
    await db
      .insert(projectAssignments)
      .values({ projectId: project.id, userId: otherCarpenter.id, organizationId: project.organizationId });

    const mine = await requestMaterial(sessionFor(carpenter), project.id, { item: "Skruer", quantity: "1 boks" });
    await requestMaterial(sessionFor(otherCarpenter), project.id, { item: "Søm", quantity: "1 boks" });

    const rows = await getMyMaterialRequests(sessionFor(carpenter));
    expect(rows.some((r) => r.id === mine.id && r.projectName === project.name)).toBe(true);
    expect(rows.some((r) => r.item === "Søm")).toBe(false);
  });
});

describe("decideMaterialRequest and markMaterialRequestFulfilled", () => {
  it("moves a request from pending to approved to fulfilled", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const { carpenter, project } = await assignedCarpenterAndProject();
    const request = await requestMaterial(sessionFor(carpenter), project.id, { item: "Skruer", quantity: "2 bokse" });

    const approved = await decideMaterialRequest(sessionFor(owner), request.id, "approved");
    expect(approved.status).toBe("approved");
    expect(approved.decidedBy).toBe(owner.id);
    expect(approved.decidedAt).not.toBeNull();

    const fulfilled = await markMaterialRequestFulfilled(sessionFor(owner), request.id);
    expect(fulfilled.status).toBe("fulfilled");
  });

  it("refuses to decide a request twice", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const { carpenter, project } = await assignedCarpenterAndProject();
    const request = await requestMaterial(sessionFor(carpenter), project.id, { item: "Skruer", quantity: "2 bokse" });

    await decideMaterialRequest(sessionFor(owner), request.id, "rejected");
    await expect(decideMaterialRequest(sessionFor(owner), request.id, "approved")).rejects.toThrow();
  });

  it("refuses to mark a still-pending request as fulfilled", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const { carpenter, project } = await assignedCarpenterAndProject();
    const request = await requestMaterial(sessionFor(carpenter), project.id, { item: "Skruer", quantity: "2 bokse" });

    await expect(markMaterialRequestFulfilled(sessionFor(owner), request.id)).rejects.toThrow();
  });
});

describe("setMaterialRequestCatalogItem", () => {
  it("sets a request's catalogItemId", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const { carpenter, project } = await assignedCarpenterAndProject();
    const request = await requestMaterial(sessionFor(carpenter), project.id, { item: "Skruer", quantity: "2 bokse" });

    const { createSupplier, deleteSupplier } = await import("./suppliers");
    const { createCatalogItem } = await import("./catalog");
    const supplier = await createSupplier(sessionFor(owner), { name: "Stark Trælast" });
    const item = await createCatalogItem(sessionFor(owner), { supplierId: supplier.id, name: "Skruer", unitPrice: 1 });

    try {
      const updated = await setMaterialRequestCatalogItem(sessionFor(owner), request.id, item.id);
      expect(updated.catalogItemId).toBe(item.id);
    } finally {
      await deleteSupplier(sessionFor(owner), supplier.id);
    }
  });

  it("rejects a non-owner session", async () => {
    const { carpenter, project } = await assignedCarpenterAndProject();
    const request = await requestMaterial(sessionFor(carpenter), project.id, { item: "Skruer", quantity: "2 bokse" });

    await expect(setMaterialRequestCatalogItem(sessionFor(carpenter), request.id, 1)).rejects.toThrow("Not authorized");
  });
});

describe("updateMaterialRequest", () => {
  it("lets the owner correct an employee's request", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const { carpenter, project } = await assignedCarpenterAndProject();
    const request = await requestMaterial(sessionFor(carpenter), project.id, { item: "Skruer", quantity: "2 bokse" });

    const updated = await updateMaterialRequest(sessionFor(owner), request.id, {
      item: "Skruer 4x50mm",
      quantity: "3 bokse",
      urgency: "urgent",
      note: "Rettet af ejer",
    });

    expect(updated.item).toBe("Skruer 4x50mm");
    expect(updated.quantity).toBe("3 bokse");
    expect(updated.urgency).toBe("urgent");
    expect(updated.note).toBe("Rettet af ejer");
    expect(updated.status).toBe("pending");
  });

  it("rejects a carpenter session", async () => {
    const { carpenter, project } = await assignedCarpenterAndProject();
    const request = await requestMaterial(sessionFor(carpenter), project.id, { item: "Skruer", quantity: "2 bokse" });

    await expect(updateMaterialRequest(sessionFor(carpenter), request.id, { item: "Andet" })).rejects.toThrow("Not authorized");
  });

  it("throws for a request id that doesn't exist", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const { carpenter, project } = await assignedCarpenterAndProject();
    const request = await requestMaterial(sessionFor(carpenter), project.id, { item: "Skruer", quantity: "2 bokse" });
    const missingId = request.id + 1_000_000;

    await expect(updateMaterialRequest(sessionFor(owner), missingId, { item: "Andet" })).rejects.toThrow("Request not found");
  });
});

describe("deleteMaterialRequest", () => {
  it("lets the owner permanently delete an employee's request", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const { carpenter, project } = await assignedCarpenterAndProject();
    const request = await requestMaterial(sessionFor(carpenter), project.id, { item: "Skruer", quantity: "2 bokse" });

    const deleted = await deleteMaterialRequest(sessionFor(owner), request.id);
    expect(deleted.id).toBe(request.id);

    const remaining = await listProjectMaterialRequests(sessionFor(owner), project.id);
    expect(remaining.some((r) => r.id === request.id)).toBe(false);
  });

  it("rejects a carpenter session", async () => {
    const { carpenter, project } = await assignedCarpenterAndProject();
    const request = await requestMaterial(sessionFor(carpenter), project.id, { item: "Skruer", quantity: "2 bokse" });

    await expect(deleteMaterialRequest(sessionFor(carpenter), request.id)).rejects.toThrow("Not authorized");
  });

  it("throws for a request id that doesn't exist", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const { carpenter, project } = await assignedCarpenterAndProject();
    const request = await requestMaterial(sessionFor(carpenter), project.id, { item: "Skruer", quantity: "2 bokse" });
    const missingId = request.id + 1_000_000;

    await expect(deleteMaterialRequest(sessionFor(owner), missingId)).rejects.toThrow("Request not found");
  });
});

describe("getPendingMaterialRequestCount and getMaterialRequestStats", () => {
  it("reports real pending/urgent counts and average response time from decided requests", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const { carpenter, project } = await assignedCarpenterAndProject();

    await requestMaterial(sessionFor(carpenter), project.id, { item: "A", quantity: "1", urgency: "urgent" });
    const toDecide = await requestMaterial(sessionFor(carpenter), project.id, { item: "B", quantity: "1" });
    await decideMaterialRequest(sessionFor(owner), toDecide.id, "approved");

    const pendingCount = await getPendingMaterialRequestCount(sessionFor(owner));
    expect(pendingCount).toBeGreaterThanOrEqual(1);

    const stats = await getMaterialRequestStats(sessionFor(owner));
    expect(stats.pendingCount).toBeGreaterThanOrEqual(1);
    expect(stats.urgentCount).toBeGreaterThanOrEqual(1);
    expect(stats.decidedThisWeek).toBeGreaterThanOrEqual(1);
    expect(stats.avgResponseHours).not.toBeNull();
  });
});

describe("organization boundary", () => {
  async function createOrgBFixtures() {
    const [orgB] = await db.insert(organizations).values({ name: "Org B (materials.test)" }).returning();
    cleanupOrgs.push(orgB.id);
    const carpenterB = await createTestUser({ role: "carpenter", organizationId: orgB.id });
    cleanupUsers.push(carpenterB.id);
    const projectB = await createTestProject({ organizationId: orgB.id, name: "Org B Project" });
    cleanupProjects.push(projectB.id);
    await db.insert(projectAssignments).values({ projectId: projectB.id, userId: carpenterB.id, organizationId: orgB.id });
    const requestB = await requestMaterial(sessionFor(carpenterB), projectB.id, { item: "Org B item", quantity: "1", urgency: "urgent" });
    return { orgB, carpenterB, projectB, requestB };
  }

  it("never surfaces another organization's request in listMaterialRequests or getMaterialRequestStats", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const statsBefore = await getMaterialRequestStats(sessionFor(owner));

    const { requestB } = await createOrgBFixtures();

    const all = await listMaterialRequests(sessionFor(owner));
    expect(all.find((r) => r.id === requestB.id)).toBeUndefined();

    const statsAfter = await getMaterialRequestStats(sessionFor(owner));
    expect(statsAfter.pendingCount).toBe(statsBefore.pendingCount);
    expect(statsAfter.urgentCount).toBe(statsBefore.urgentCount);
  });

  it("excludes a request from getMyMaterialRequests when its organizationId doesn't match the caller's, even though requestedBy matches", async () => {
    const { carpenter, project } = await assignedCarpenterAndProject();
    const { orgB } = await createOrgBFixtures();
    // Defense in depth: this row can only normally arise from a bug
    // elsewhere, but getMyMaterialRequests must not rely on requestedBy
    // alone to scope by organization.
    const [mismatched] = await db
      .insert(materialRequests)
      .values({ organizationId: orgB.id, projectId: project.id, requestedBy: carpenter.id, item: "Mismatched", quantity: "1" })
      .returning();

    const rows = await getMyMaterialRequests(sessionFor(carpenter));
    expect(rows.find((r) => r.id === mismatched.id)).toBeUndefined();
  });
});
