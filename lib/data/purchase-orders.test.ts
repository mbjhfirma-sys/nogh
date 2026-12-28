import { describe, it, expect, afterEach } from "vitest";
import {
  createTestUser,
  createTestProject,
  deleteTestUser,
  deleteTestProject,
  deleteTestPurchaseOrder,
  deleteAllMaterialRequestsForProject,
} from "@/db/test-helpers";
import { createSupplier, deleteSupplier } from "./suppliers";
import { createCatalogItem } from "./catalog";
import { requestMaterial, decideMaterialRequest } from "./materials";
import {
  createPurchaseOrder,
  listPurchaseOrders,
  getPurchaseOrder,
  advancePurchaseOrderStatus,
  deletePurchaseOrder,
  autoDraftPurchaseOrders,
} from "./purchase-orders";
import type { AppSession } from "./session";

const cleanupUsers: number[] = [];
const cleanupProjects: number[] = [];

afterEach(async () => {
  const projectIds = cleanupProjects.splice(0);
  await Promise.all(projectIds.map(deleteAllMaterialRequestsForProject));
  await Promise.all(projectIds.map(deleteTestProject));
  for (const id of cleanupUsers.splice(0)) await deleteTestUser(id);
});

function ownerSession(user: { id: number; organizationId: number }): AppSession {
  return { user: { id: user.id, role: "owner", organizationId: user.organizationId } };
}
function carpenterSession(user: { id: number; organizationId: number }): AppSession {
  return { user: { id: user.id, role: "carpenter", organizationId: user.organizationId } };
}

async function setup() {
  const owner = await createTestUser({ role: "owner" });
  cleanupUsers.push(owner.id);
  const supplier = await createSupplier(ownerSession(owner), { name: "Stark Trælast" });
  return { owner, supplier };
}

describe("createPurchaseOrder", () => {
  it("creates a purchase order with line totals computed from quantity and unitPrice", async () => {
    const { owner, supplier } = await setup();
    const po = await createPurchaseOrder(ownerSession(owner), {
      supplierId: supplier.id,
      lineItems: [
        { description: "Skrue 4x40", quantity: 10, unitPrice: 0.5 },
        { description: "Søm 3x80", quantity: 4, unitPrice: 1.25 },
      ],
    });

    try {
      expect(po.status).toBe("draft");
      const detail = await getPurchaseOrder(ownerSession(owner), po.id);
      expect(detail.lineItems).toHaveLength(2);
      expect(detail.lineItems[0].lineTotal).toBe(5);
      expect(detail.lineItems[1].lineTotal).toBe(5);
    } finally {
      await deleteTestPurchaseOrder(po.id);
      await deleteSupplier(ownerSession(owner), supplier.id);
    }
  });

  it("rejects a non-owner session for every function", async () => {
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const session = carpenterSession(carpenter);

    await expect(createPurchaseOrder(session, { supplierId: 1, lineItems: [] })).rejects.toThrow("Not authorized");
    await expect(listPurchaseOrders(session)).rejects.toThrow("Not authorized");
    await expect(getPurchaseOrder(session, 1)).rejects.toThrow("Not authorized");
    await expect(advancePurchaseOrderStatus(session, 1, "sent")).rejects.toThrow("Not authorized");
    await expect(deletePurchaseOrder(session, 1)).rejects.toThrow("Not authorized");
  });
});

describe("advancePurchaseOrderStatus", () => {
  it("advances draft -> sent -> confirmed -> received in order", async () => {
    const { owner, supplier } = await setup();
    const po = await createPurchaseOrder(ownerSession(owner), {
      supplierId: supplier.id,
      lineItems: [{ description: "X", quantity: 1, unitPrice: 1 }],
    });

    try {
      const sent = await advancePurchaseOrderStatus(ownerSession(owner), po.id, "sent");
      expect(sent.status).toBe("sent");
      expect(sent.sentAt).not.toBeNull();

      const confirmed = await advancePurchaseOrderStatus(ownerSession(owner), po.id, "confirmed");
      expect(confirmed.status).toBe("confirmed");
      expect(confirmed.confirmedAt).not.toBeNull();

      const received = await advancePurchaseOrderStatus(ownerSession(owner), po.id, "received");
      expect(received.status).toBe("received");
      expect(received.receivedAt).not.toBeNull();
    } finally {
      await deleteTestPurchaseOrder(po.id);
      await deleteSupplier(ownerSession(owner), supplier.id);
    }
  });

  it("rejects skipping a status (draft -> confirmed)", async () => {
    const { owner, supplier } = await setup();
    const po = await createPurchaseOrder(ownerSession(owner), {
      supplierId: supplier.id,
      lineItems: [{ description: "X", quantity: 1, unitPrice: 1 }],
    });

    try {
      await expect(advancePurchaseOrderStatus(ownerSession(owner), po.id, "confirmed")).rejects.toThrow(
        "Kan ikke springe status over"
      );
    } finally {
      await deleteTestPurchaseOrder(po.id);
      await deleteSupplier(ownerSession(owner), supplier.id);
    }
  });
});

describe("autoDraftPurchaseOrders", () => {
  it("auto-drafts one purchase order per best-price supplier from approved requests", async () => {
    const { owner, supplier } = await setup();
    const supplierB = await createSupplier(ownerSession(owner), { name: "Supplier B" });
    const project = await createTestProject({ organizationId: owner.organizationId });
    cleanupProjects.push(project.id);

    // Names unique to this test run - a literal shared name (e.g. "Spunset
    // 95mm") collided with other test files' own fixtures in this same
    // default org under full-suite concurrency, breaking this test's exact
    // length/supplier assertions.
    const suffix = Math.random().toString(36).slice(2, 10);
    const itemNameA = `Spunset 95mm (${suffix})`;
    const itemNameB = `Søm 3x80 (${suffix})`;

    await createCatalogItem(ownerSession(owner), { supplierId: supplier.id, name: itemNameA, unitPrice: 100 });
    await createCatalogItem(ownerSession(owner), { supplierId: supplierB.id, name: itemNameB, unitPrice: 50 });

    const requestA = await requestMaterial(ownerSession(owner), project.id, { item: itemNameA, quantity: "10 stk" });
    await decideMaterialRequest(ownerSession(owner), requestA.id, "approved");
    const requestB = await requestMaterial(ownerSession(owner), project.id, { item: itemNameB, quantity: "4 kg" });
    await decideMaterialRequest(ownerSession(owner), requestB.id, "approved");

    let createdOrderIds: number[] = [];
    try {
      const result = await autoDraftPurchaseOrders(ownerSession(owner), project.id);
      createdOrderIds = result.ordersCreated.map((po) => po.id);

      expect(result.ordersCreated).toHaveLength(2);
      expect(result.unmatched).toHaveLength(0);

      const supplierIds = result.ordersCreated.map((po) => po.supplierId).sort();
      expect(supplierIds).toEqual([supplier.id, supplierB.id].sort());
    } finally {
      for (const id of createdOrderIds) await deleteTestPurchaseOrder(id);
      await deleteSupplier(ownerSession(owner), supplier.id);
      await deleteSupplier(ownerSession(owner), supplierB.id);
    }
  });

  it("resolves each approved request's own best price independently - across distinct names and an unmatched one - when batching lookups in one call", async () => {
    const { owner, supplier } = await setup();
    const supplierB = await createSupplier(ownerSession(owner), { name: "Supplier B" });
    const project = await createTestProject({ organizationId: owner.organizationId });
    cleanupProjects.push(project.id);

    const suffix = Math.random().toString(36).slice(2, 10);
    const itemNameA = `Spunset 95mm (${suffix})`;
    const itemNameB = `Søm 3x80 (${suffix})`;
    const itemNameUnmatched = `Helt ukendt vare (${suffix})`;

    // Both suppliers carry item A - only the cheaper one (supplierB, via its
    // discount) should win its request's best-price match.
    await createCatalogItem(ownerSession(owner), { supplierId: supplier.id, name: itemNameA, unitPrice: 100 });
    await createCatalogItem(ownerSession(owner), { supplierId: supplierB.id, name: itemNameA, unitPrice: 60 });
    await createCatalogItem(ownerSession(owner), { supplierId: supplier.id, name: itemNameB, unitPrice: 50 });

    const requestA = await requestMaterial(ownerSession(owner), project.id, { item: itemNameA, quantity: "10 stk" });
    await decideMaterialRequest(ownerSession(owner), requestA.id, "approved");
    const requestB = await requestMaterial(ownerSession(owner), project.id, { item: itemNameB, quantity: "4 kg" });
    await decideMaterialRequest(ownerSession(owner), requestB.id, "approved");
    const requestUnmatched = await requestMaterial(ownerSession(owner), project.id, { item: itemNameUnmatched, quantity: "1" });
    await decideMaterialRequest(ownerSession(owner), requestUnmatched.id, "approved");

    let createdOrderIds: number[] = [];
    try {
      const result = await autoDraftPurchaseOrders(ownerSession(owner), project.id);
      createdOrderIds = result.ordersCreated.map((po) => po.id);

      expect(result.unmatched).toEqual([{ requestId: requestUnmatched.id, item: itemNameUnmatched }]);
      expect(result.ordersCreated).toHaveLength(2);
      const orderBySupplier = new Map(result.ordersCreated.map((po) => [po.supplierId, po]));
      const detailA = await getPurchaseOrder(ownerSession(owner), orderBySupplier.get(supplierB.id)!.id);
      expect(detailA.lineItems.map((l) => l.unitPrice)).toEqual([60]);
      const detailB = await getPurchaseOrder(ownerSession(owner), orderBySupplier.get(supplier.id)!.id);
      expect(detailB.lineItems.map((l) => l.unitPrice)).toEqual([50]);
    } finally {
      for (const id of createdOrderIds) await deleteTestPurchaseOrder(id);
      await deleteSupplier(ownerSession(owner), supplier.id);
      await deleteSupplier(ownerSession(owner), supplierB.id);
    }
  });

  it("returns unmatched requests without creating an order for them", async () => {
    const { owner, supplier } = await setup();
    const project = await createTestProject({ organizationId: owner.organizationId });
    cleanupProjects.push(project.id);

    const request = await requestMaterial(ownerSession(owner), project.id, { item: "Helt ukendt vare", quantity: "1" });
    await decideMaterialRequest(ownerSession(owner), request.id, "approved");

    try {
      const result = await autoDraftPurchaseOrders(ownerSession(owner), project.id);
      expect(result.ordersCreated).toHaveLength(0);
      expect(result.unmatched).toEqual([{ requestId: request.id, item: "Helt ukendt vare" }]);
    } finally {
      await deleteSupplier(ownerSession(owner), supplier.id);
    }
  });

  it("ignores pending and rejected requests", async () => {
    const { owner, supplier } = await setup();
    const project = await createTestProject({ organizationId: owner.organizationId });
    cleanupProjects.push(project.id);

    const itemName = `Spunset 95mm (${Math.random().toString(36).slice(2, 10)})`;
    await createCatalogItem(ownerSession(owner), { supplierId: supplier.id, name: itemName, unitPrice: 100 });

    const pending = await requestMaterial(ownerSession(owner), project.id, { item: itemName, quantity: "1" });
    const rejectedRequest = await requestMaterial(ownerSession(owner), project.id, { item: itemName, quantity: "1" });
    await decideMaterialRequest(ownerSession(owner), rejectedRequest.id, "rejected");
    void pending;

    try {
      const result = await autoDraftPurchaseOrders(ownerSession(owner), project.id);
      expect(result.ordersCreated).toHaveLength(0);
      expect(result.unmatched).toHaveLength(0);
    } finally {
      await deleteSupplier(ownerSession(owner), supplier.id);
    }
  });

  it("does not re-draft a request that is already a line item on an existing order", async () => {
    const { owner, supplier } = await setup();
    const project = await createTestProject({ organizationId: owner.organizationId });
    cleanupProjects.push(project.id);

    const itemName = `Spunset 95mm (${Math.random().toString(36).slice(2, 10)})`;
    await createCatalogItem(ownerSession(owner), { supplierId: supplier.id, name: itemName, unitPrice: 100 });
    const request = await requestMaterial(ownerSession(owner), project.id, { item: itemName, quantity: "1" });
    await decideMaterialRequest(ownerSession(owner), request.id, "approved");

    const createdOrderIds: number[] = [];
    try {
      const first = await autoDraftPurchaseOrders(ownerSession(owner), project.id);
      createdOrderIds.push(...first.ordersCreated.map((po) => po.id));
      expect(first.ordersCreated).toHaveLength(1);

      const second = await autoDraftPurchaseOrders(ownerSession(owner), project.id);
      createdOrderIds.push(...second.ordersCreated.map((po) => po.id));
      expect(second.ordersCreated).toHaveLength(0);
      expect(second.unmatched).toHaveLength(0);

      const list = await listPurchaseOrders(ownerSession(owner), { projectId: project.id });
      expect(list).toHaveLength(1);
    } finally {
      for (const id of createdOrderIds) await deleteTestPurchaseOrder(id);
      await deleteSupplier(ownerSession(owner), supplier.id);
    }
  });

  it("re-drafts a request whose previous draft order was deleted", async () => {
    const { owner, supplier } = await setup();
    const project = await createTestProject({ organizationId: owner.organizationId });
    cleanupProjects.push(project.id);

    const itemName = `Spunset 95mm (${Math.random().toString(36).slice(2, 10)})`;
    await createCatalogItem(ownerSession(owner), { supplierId: supplier.id, name: itemName, unitPrice: 100 });
    const request = await requestMaterial(ownerSession(owner), project.id, { item: itemName, quantity: "1" });
    await decideMaterialRequest(ownerSession(owner), request.id, "approved");

    let createdOrderIds: number[] = [];
    try {
      const first = await autoDraftPurchaseOrders(ownerSession(owner), project.id);
      await deletePurchaseOrder(ownerSession(owner), first.ordersCreated[0].id);

      const second = await autoDraftPurchaseOrders(ownerSession(owner), project.id);
      createdOrderIds = second.ordersCreated.map((po) => po.id);
      expect(second.ordersCreated).toHaveLength(1);
    } finally {
      for (const id of createdOrderIds) await deleteTestPurchaseOrder(id);
      await deleteSupplier(ownerSession(owner), supplier.id);
    }
  });
});

describe("deletePurchaseOrder", () => {
  it("deletes a draft purchase order", async () => {
    const { owner, supplier } = await setup();
    const po = await createPurchaseOrder(ownerSession(owner), {
      supplierId: supplier.id,
      lineItems: [{ description: "X", quantity: 1, unitPrice: 1 }],
    });

    try {
      await deletePurchaseOrder(ownerSession(owner), po.id);

      const list = await listPurchaseOrders(ownerSession(owner));
      expect(list.some((p) => p.id === po.id)).toBe(false);
    } finally {
      await deleteSupplier(ownerSession(owner), supplier.id);
    }
  });

  it("rejects deleting a non-draft purchase order", async () => {
    const { owner, supplier } = await setup();
    const po = await createPurchaseOrder(ownerSession(owner), {
      supplierId: supplier.id,
      lineItems: [{ description: "X", quantity: 1, unitPrice: 1 }],
    });
    await advancePurchaseOrderStatus(ownerSession(owner), po.id, "sent");

    try {
      await expect(deletePurchaseOrder(ownerSession(owner), po.id)).rejects.toThrow();
    } finally {
      await deleteTestPurchaseOrder(po.id);
      await deleteSupplier(ownerSession(owner), supplier.id);
    }
  });
});
