import { describe, it, expect, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import { createTestUser, deleteTestUser } from "@/db/test-helpers";
import { organizations } from "@/db/schema";
import { db } from "@/db";
import { listExternalContacts, createExternalContact, deleteExternalContact } from "./external-contacts";
import type { AppSession } from "./session";

const cleanupUsers: number[] = [];
const cleanupOrgs: number[] = [];

afterEach(async () => {
  for (const id of cleanupUsers.splice(0)) await deleteTestUser(id);
  // Orgs last: users above still reference their organization_id row until
  // their own deletes above have committed.
  for (const id of cleanupOrgs.splice(0)) await db.delete(organizations).where(eq(organizations.id, id));
});

function ownerSession(user: { id: number; organizationId: number }): AppSession {
  return { user: { id: user.id, role: "owner", organizationId: user.organizationId } };
}
function carpenterSession(user: { id: number; organizationId: number }): AppSession {
  return { user: { id: user.id, role: "carpenter", organizationId: user.organizationId } };
}

describe("createExternalContact / listExternalContacts", () => {
  it("lets the owner create one, and both roles can list it", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);

    const created = await createExternalContact(ownerSession(owner), {
      name: "Test Pedel",
      title: "Ejendomsfunktionær",
      phone: "22 43 49 28",
    });

    try {
      expect(created.name).toBe("Test Pedel");

      const fromOwner = await listExternalContacts(ownerSession(owner));
      expect(fromOwner.some((c) => c.id === created.id)).toBe(true);

      const fromCarpenter = await listExternalContacts(carpenterSession(carpenter));
      const found = fromCarpenter.find((c) => c.id === created.id);
      expect(found).toEqual({
        id: created.id,
        organizationId: owner.organizationId,
        name: "Test Pedel",
        title: "Ejendomsfunktionær",
        phone: "22 43 49 28",
        createdAt: found!.createdAt,
      });
    } finally {
      await deleteExternalContact(ownerSession(owner), created.id);
    }
  });

  it("rejects a carpenter session for create and delete", async () => {
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);

    await expect(
      createExternalContact(carpenterSession(carpenter), { name: "X" })
    ).rejects.toThrow("Not authorized");
    await expect(deleteExternalContact(carpenterSession(carpenter), 999999)).rejects.toThrow("Not authorized");
  });

  it("rejects a blank name", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);

    await expect(createExternalContact(ownerSession(owner), { name: "   " })).rejects.toThrow("Navn er påkrævet");
  });

  it("deleting removes it from the list", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);

    const created = await createExternalContact(ownerSession(owner), { name: "Temp Contact" });
    await deleteExternalContact(ownerSession(owner), created.id);

    const list = await listExternalContacts(ownerSession(owner));
    expect(list.some((c) => c.id === created.id)).toBe(false);
  });
});

describe("organization boundary", () => {
  it("never returns another organization's external contact from listExternalContacts", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const created = await createExternalContact(ownerSession(owner), { name: "Org A Pedel" });

    const [orgB] = await db.insert(organizations).values({ name: "Org B (external-contacts.test)" }).returning();
    cleanupOrgs.push(orgB.id);
    const ownerB = await createTestUser({ role: "owner", organizationId: orgB.id });
    cleanupUsers.push(ownerB.id);

    try {
      const fromOrgB = await listExternalContacts(ownerSession(ownerB));
      expect(fromOrgB.some((c) => c.id === created.id)).toBe(false);
    } finally {
      await deleteExternalContact(ownerSession(owner), created.id);
    }
  });

  it("refuses to let another organization delete this organization's external contact", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const created = await createExternalContact(ownerSession(owner), { name: "Org A Pedel" });

    const [orgB] = await db.insert(organizations).values({ name: "Org B (external-contacts.test)" }).returning();
    cleanupOrgs.push(orgB.id);
    const ownerB = await createTestUser({ role: "owner", organizationId: orgB.id });
    cleanupUsers.push(ownerB.id);

    await deleteExternalContact(ownerSession(ownerB), created.id);

    const stillThere = await listExternalContacts(ownerSession(owner));
    expect(stillThere.some((c) => c.id === created.id)).toBe(true);
    await deleteExternalContact(ownerSession(owner), created.id);
  });
});
