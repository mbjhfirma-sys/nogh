import { describe, it, expect, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import {
  createTestUser,
  deleteTestUser,
  createTestCustomer,
  deleteTestCustomer,
  deleteAllAssignmentsForProject,
  deleteAllPhotosForProject,
  deleteAllDocumentsForProject,
} from "@/db/test-helpers";
import { customerContacts, customerAddresses, projects, projectPhotos, projectDocuments, organizations } from "@/db/schema";
import { db } from "@/db";
import {
  listCustomers,
  createCustomer,
  updateCustomer,
  getCustomerDetail,
  createCustomerContact,
  updateCustomerContact,
  createCustomerAddress,
  updateCustomerAddress,
  listAddressesForCustomer,
  getAddressHistory,
} from "./customers";
import { createProject } from "./projects";
import type { AppSession } from "./session";

const cleanupUsers: number[] = [];
const cleanupCustomers: number[] = [];
const cleanupProjects: number[] = [];
const cleanupOrgs: number[] = [];

afterEach(async () => {
  for (const id of cleanupProjects.splice(0)) {
    // createProject (used by the address-history tests below) auto-assigns
    // every active carpenter in the organization - clear those rows first or
    // the project delete fails on a foreign-key violation.
    await deleteAllAssignmentsForProject(id);
    await db.delete(projects).where(eq(projects.id, id));
  }
  for (const id of cleanupCustomers.splice(0)) await deleteTestCustomer(id);
  for (const id of cleanupUsers.splice(0)) await deleteTestUser(id);
  // Orgs last: users/customers above still reference their organization_id
  // row until their own deletes above have committed.
  for (const id of cleanupOrgs.splice(0)) await db.delete(organizations).where(eq(organizations.id, id));
});

function ownerSession(user: { id: number; organizationId: number }): AppSession {
  return { user: { id: user.id, role: "owner", organizationId: user.organizationId } };
}
function carpenterSession(user: { id: number; organizationId: number }): AppSession {
  return { user: { id: user.id, role: "carpenter", organizationId: user.organizationId } };
}

describe("customers data layer", () => {
  it("creates, lists, and updates a customer", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);

    const created = await createCustomer(ownerSession(owner), { type: "private", name: "Test Kunde" });
    cleanupCustomers.push(created.id);
    expect(created.name).toBe("Test Kunde");
    expect(created.type).toBe("private");
    expect(created.organizationId).toBe(owner.organizationId);

    const list = await listCustomers(ownerSession(owner));
    expect(list.some((c) => c.id === created.id)).toBe(true);

    const updated = await updateCustomer(ownerSession(owner), created.id, {
      name: "Opdateret Kunde",
      discountPercent: 10,
    });
    expect(updated.name).toBe("Opdateret Kunde");
    expect(updated.discountPercent).toBe(10);
  });

  it("rejects a blank name on create", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);

    await expect(createCustomer(ownerSession(owner), { type: "private", name: "   " })).rejects.toThrow(
      "Navn er påkrævet"
    );
  });

  it("lists customers newest first, regardless of later edits", async () => {
    const owner = await createOwnerInNewOrg(cleanupOrgs, cleanupUsers, "Org (customers.test ordering)");
    const session = ownerSession(owner);
    const ids: number[] = [];
    for (const name of ["Første", "Anden", "Tredje"]) {
      const created = await createCustomer(session, { type: "private", name });
      cleanupCustomers.push(created.id);
      ids.unshift(created.id);
    }
    await updateCustomer(session, ids[1], { phone: "12345678" });
    expect((await listCustomers(session)).map((c) => c.id)).toEqual(ids);
  });

  it("rejects a blank name on update, trims a padded one, and allows an update without a name", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);
    const session = ownerSession(owner);

    await expect(updateCustomer(session, customer.id, { name: "   " })).rejects.toThrow("Navn er påkrævet");
    expect((await getCustomerDetail(session, customer.id)).name).toBe(customer.name);
    expect((await updateCustomer(session, customer.id, { name: "  Ny  " })).name).toBe("Ny");
    expect((await updateCustomer(session, customer.id, { phone: "1" })).name).toBe("Ny");
  });

  it("clears optional customer, contact and address fields set to null, and leaves undefined ones alone", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const session = ownerSession(owner);
    const filled = {
      cvr: "12345678",
      email: "a@b.dk",
      phone: "12345678",
      discountPercent: 10,
      discountNote: "Fast",
      paymentTermsDays: 30,
    };
    const customer = await createCustomer(session, { type: "business", name: "Ryddes", ...filled });
    cleanupCustomers.push(customer.id);
    const contact = await createCustomerContact(session, customer.id, { name: "Bo", title: "Chef", email: "bo@b.dk" });
    const address = await createCustomerAddress(session, customer.id, { address: "Vej 1", label: "Lager", ean: "579" });

    await updateCustomer(session, customer.id, { type: "business", cvr: undefined, phone: undefined });
    expect(await getCustomerDetail(session, customer.id)).toMatchObject(filled);

    const cleared = {
      cvr: null,
      email: null,
      phone: null,
      discountPercent: null,
      discountNote: null,
      paymentTermsDays: null,
    };
    await updateCustomer(session, customer.id, cleared);
    await updateCustomerContact(session, contact.id, { title: null, email: null });
    await updateCustomerAddress(session, address.id, { label: null, ean: null });

    const detail = await getCustomerDetail(session, customer.id);
    expect(detail).toMatchObject(cleared);
    expect(detail.contacts[0]).toMatchObject({ name: "Bo", title: null, email: null });
    expect(detail.addresses[0]).toMatchObject({ address: "Vej 1", label: null, ean: null });
  });

  it("rejects a carpenter session for every customer mutation and read", async () => {
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const customer = await createTestCustomer({ organizationId: carpenter.organizationId });
    cleanupCustomers.push(customer.id);

    await expect(createCustomer(carpenterSession(carpenter), { type: "private", name: "X" })).rejects.toThrow(
      "Not authorized"
    );
    await expect(listCustomers(carpenterSession(carpenter))).rejects.toThrow("Not authorized");
    await expect(updateCustomer(carpenterSession(carpenter), customer.id, { name: "Y" })).rejects.toThrow(
      "Not authorized"
    );
    await expect(getCustomerDetail(carpenterSession(carpenter), customer.id)).rejects.toThrow("Not authorized");
    await expect(createCustomerContact(carpenterSession(carpenter), customer.id, { name: "Y" })).rejects.toThrow(
      "Not authorized"
    );
    await expect(
      createCustomerAddress(carpenterSession(carpenter), customer.id, { address: "Vej 1" })
    ).rejects.toThrow("Not authorized");
  });

  it("creates and updates a customer contact", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);

    const contact = await createCustomerContact(ownerSession(owner), customer.id, {
      name: "Test Kontakt",
      email: "kontakt@example.com",
    });
    expect(contact.customerId).toBe(customer.id);
    expect(contact.isPrimary).toBe(false);

    const updated = await updateCustomerContact(ownerSession(owner), contact.id, {
      isPrimary: true,
      title: "Direktør",
    });
    expect(updated.isPrimary).toBe(true);
    expect(updated.title).toBe("Direktør");
  });

  it("creates and updates a customer address, and lists addresses for the customer", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);

    const address = await createCustomerAddress(ownerSession(owner), customer.id, {
      address: "Testvej 1",
      label: "Lager",
    });
    expect(address.customerId).toBe(customer.id);
    expect(address.isBilling).toBe(false);

    const updated = await updateCustomerAddress(ownerSession(owner), address.id, { isBilling: true });
    expect(updated.isBilling).toBe(true);

    const list = await listAddressesForCustomer(ownerSession(owner), customer.id);
    expect(list.map((a) => a.id)).toContain(address.id);
  });

  it("saves latitude/longitude on a new address when provided", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);

    const address = await createCustomerAddress(ownerSession(owner), customer.id, {
      address: "Koordinatvej 1",
      latitude: 55.6761,
      longitude: 12.5683,
    });
    expect(address.latitude).toBe(55.6761);
    expect(address.longitude).toBe(12.5683);
  });

  it("leaves latitude/longitude null when not provided", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);

    const address = await createCustomerAddress(ownerSession(owner), customer.id, { address: "Ukendtvej 1" });
    expect(address.latitude).toBeNull();
    expect(address.longitude).toBeNull();
  });

  it("updates an existing address's coordinates", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);
    const address = await createCustomerAddress(ownerSession(owner), customer.id, { address: "Opdateringsvej 1" });

    const updated = await updateCustomerAddress(ownerSession(owner), address.id, {
      latitude: 56.1629,
      longitude: 10.2039,
    });
    expect(updated.latitude).toBe(56.1629);
    expect(updated.longitude).toBe(10.2039);
  });

  it("getCustomerDetail returns the customer with its contacts, addresses, and projects", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const customer = await createTestCustomer({ organizationId: owner.organizationId, name: "Detail Kunde" });
    cleanupCustomers.push(customer.id);
    const contact = await createCustomerContact(ownerSession(owner), customer.id, { name: "Detail Kontakt" });
    const address = await createCustomerAddress(ownerSession(owner), customer.id, { address: "Detailvej 1" });
    const [project] = await db
      .insert(projects)
      .values({
        organizationId: owner.organizationId,
        name: "Detail Projekt",
        address: "Detailvej 1",
        customerId: customer.id,
      })
      .returning();
    cleanupProjects.push(project.id);

    const detail = await getCustomerDetail(ownerSession(owner), customer.id);
    expect(detail.id).toBe(customer.id);
    expect(detail.name).toBe("Detail Kunde");
    expect(detail.contacts.map((c) => c.id)).toContain(contact.id);
    expect(detail.addresses.map((a) => a.id)).toContain(address.id);
    expect(detail.projects).toContainEqual({
      id: project.id,
      name: "Detail Projekt",
      address: "Detailvej 1",
      status: "planned",
    });
  });

  it("throws Customer not found for a nonexistent id across every entity", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);

    await expect(getCustomerDetail(ownerSession(owner), 999999999)).rejects.toThrow("Customer not found");
    await expect(updateCustomer(ownerSession(owner), 999999999, { name: "X" })).rejects.toThrow(
      "Customer not found"
    );
    await expect(updateCustomerContact(ownerSession(owner), 999999999, { name: "X" })).rejects.toThrow(
      "Customer not found"
    );
    await expect(updateCustomerAddress(ownerSession(owner), 999999999, { address: "X" })).rejects.toThrow(
      "Customer not found"
    );
  });
});

// createTestUser({ role: "owner" }) with no organizationId override resolves
// through db/test-helpers.ts's memoized getDefaultOrganizationId() - two such
// calls land in the SAME organization, not different ones (that memoization
// is deliberate: see its own comment on avoiding cross-call races). Every
// boundary test below therefore creates its own second organization and
// passes its id explicitly, the same way tasks.test.ts and
// external-contacts.test.ts already do for their own "organization boundary"
// blocks - a bare second createTestUser() call does not by itself produce a
// different organization.
async function createOwnerInNewOrg(cleanupOrgs: number[], cleanupUsers: number[], label: string) {
  const [org] = await db.insert(organizations).values({ name: label }).returning();
  cleanupOrgs.push(org.id);
  const owner = await createTestUser({ role: "owner", organizationId: org.id });
  cleanupUsers.push(owner.id);
  return owner;
}

describe("organization boundary", () => {
  it("never returns another organization's customer from getCustomerDetail", async () => {
    const ownerA = await createTestUser({ role: "owner" });
    cleanupUsers.push(ownerA.id);
    const ownerB = await createOwnerInNewOrg(cleanupOrgs, cleanupUsers, "Org B (customers.test getCustomerDetail)");
    const customerB = await createTestCustomer({ organizationId: ownerB.organizationId });
    cleanupCustomers.push(customerB.id);
    const sessionA: AppSession = { user: { id: ownerA.id, role: "owner", organizationId: ownerA.organizationId } };
    await expect(getCustomerDetail(sessionA, customerB.id)).rejects.toThrow("Customer not found");
  });

  it("refuses to create a contact under another organization's customer, and creates no row", async () => {
    const ownerA = await createTestUser({ role: "owner" });
    cleanupUsers.push(ownerA.id);
    const sessionA: AppSession = { user: { id: ownerA.id, role: "owner", organizationId: ownerA.organizationId } };
    const ownerB = await createOwnerInNewOrg(cleanupOrgs, cleanupUsers, "Org B (customers.test createContact)");
    const customerB = await createTestCustomer({ organizationId: ownerB.organizationId });
    cleanupCustomers.push(customerB.id);
    await expect(createCustomerContact(sessionA, customerB.id, { name: "Foreign" })).rejects.toThrow(
      "Customer not found"
    );
    const leaked = await db.select().from(customerContacts).where(eq(customerContacts.customerId, customerB.id));
    expect(leaked).toHaveLength(0);
  });

  it("refuses to create an address under another organization's customer, and creates no row", async () => {
    const ownerA = await createTestUser({ role: "owner" });
    cleanupUsers.push(ownerA.id);
    const sessionA: AppSession = { user: { id: ownerA.id, role: "owner", organizationId: ownerA.organizationId } };
    const ownerB = await createOwnerInNewOrg(cleanupOrgs, cleanupUsers, "Org B (customers.test createAddress)");
    const customerB = await createTestCustomer({ organizationId: ownerB.organizationId });
    cleanupCustomers.push(customerB.id);
    await expect(createCustomerAddress(sessionA, customerB.id, { address: "Foreign" })).rejects.toThrow(
      "Customer not found"
    );
    const leaked = await db.select().from(customerAddresses).where(eq(customerAddresses.customerId, customerB.id));
    expect(leaked).toHaveLength(0);
  });

  it("never lets updateCustomerContact modify another organization's contact", async () => {
    const ownerA = await createTestUser({ role: "owner" });
    cleanupUsers.push(ownerA.id);
    const ownerB = await createOwnerInNewOrg(cleanupOrgs, cleanupUsers, "Org B (customers.test updateContact)");
    const customerB = await createTestCustomer({ organizationId: ownerB.organizationId });
    cleanupCustomers.push(customerB.id);
    const contactB = await createCustomerContact(ownerSession(ownerB), customerB.id, { name: "B Kontakt" });

    await expect(
      updateCustomerContact(ownerSession(ownerA), contactB.id, { name: "Hacked" })
    ).rejects.toThrow("Customer not found");

    const [untouched] = await db.select().from(customerContacts).where(eq(customerContacts.id, contactB.id));
    expect(untouched.name).toBe("B Kontakt");
  });

  it("never lets updateCustomerAddress modify another organization's address", async () => {
    const ownerA = await createTestUser({ role: "owner" });
    cleanupUsers.push(ownerA.id);
    const ownerB = await createOwnerInNewOrg(cleanupOrgs, cleanupUsers, "Org B (customers.test updateAddress)");
    const customerB = await createTestCustomer({ organizationId: ownerB.organizationId });
    cleanupCustomers.push(customerB.id);
    const addressB = await createCustomerAddress(ownerSession(ownerB), customerB.id, { address: "B Vej 1" });

    await expect(
      updateCustomerAddress(ownerSession(ownerA), addressB.id, { address: "Hacked" })
    ).rejects.toThrow("Customer not found");

    const [untouched] = await db.select().from(customerAddresses).where(eq(customerAddresses.id, addressB.id));
    expect(untouched.address).toBe("B Vej 1");
  });

  it("never returns another organization's customers from listCustomers", async () => {
    const ownerA = await createTestUser({ role: "owner" });
    cleanupUsers.push(ownerA.id);
    const customerA = await createCustomer(ownerSession(ownerA), { type: "private", name: "Org A Kunde" });
    cleanupCustomers.push(customerA.id);

    const ownerB = await createOwnerInNewOrg(cleanupOrgs, cleanupUsers, "Org B (customers.test listCustomers)");

    const fromB = await listCustomers(ownerSession(ownerB));
    expect(fromB.some((c) => c.id === customerA.id)).toBe(false);
  });
});

describe("projects linked across organizations", () => {
  it("keeps another organization's project out of the customer detail and address history, even if a row links it", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const session = ownerSession(owner);
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);
    const address = await createCustomerAddress(session, customer.id, { address: "Grænsevej 1" });
    const ownerB = await createOwnerInNewOrg(cleanupOrgs, cleanupUsers, "Org B (customers.test corrupt link)");
    // Inserted directly: every lib/data write already refuses this pairing.
    const [foreign] = await db
      .insert(projects)
      .values({
        organizationId: ownerB.organizationId,
        name: "Fremmed",
        address: "x",
        customerId: customer.id,
        customerAddressId: address.id,
      })
      .returning();
    cleanupProjects.push(foreign.id);

    expect((await getCustomerDetail(session, customer.id)).projects).toEqual([]);
    expect(await getAddressHistory(session, address.id)).toEqual([]);
  });
});

describe("address history", () => {
  it("lists every project that ever pointed at this address, newest first, with its photos and documents", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const customer = await createTestCustomer({ organizationId: owner.organizationId });
    cleanupCustomers.push(customer.id);
    const address = await createCustomerAddress(ownerSession(owner), customer.id, { address: "Historievej 1" });

    const older = await createProject(ownerSession(owner), {
      name: "Ældre Projekt",
      address: "Historievej 1",
      customerAddressId: address.id,
    });
    cleanupProjects.push(older.id);
    const newer = await createProject(ownerSession(owner), {
      name: "Nyere Projekt",
      address: "Historievej 1",
      customerAddressId: address.id,
    });
    cleanupProjects.push(newer.id);

    await db.insert(projectPhotos).values({
      projectId: older.id,
      userId: owner.id,
      blobUrl: "https://blob.test/historik-a.jpg",
      organizationId: owner.organizationId,
    });
    await db.insert(projectDocuments).values({
      projectId: newer.id,
      uploadedBy: owner.id,
      blobUrl: "https://blob.test/historik-a.pdf",
      filename: "historik.pdf",
      organizationId: owner.organizationId,
    });

    // Org B has its own, identically-shaped address ("same-shaped") - its
    // project must never leak into Org A's history for address.id.
    const ownerB = await createOwnerInNewOrg(cleanupOrgs, cleanupUsers, "Org B (customers.test address history)");
    const customerB = await createTestCustomer({ organizationId: ownerB.organizationId });
    cleanupCustomers.push(customerB.id);
    const addressB = await createCustomerAddress(ownerSession(ownerB), customerB.id, { address: "Historievej 1" });
    const projectB = await createProject(ownerSession(ownerB), {
      name: "Org B Projekt",
      address: "Historievej 1",
      customerAddressId: addressB.id,
    });
    cleanupProjects.push(projectB.id);

    try {
      const history = await getAddressHistory(ownerSession(owner), address.id);

      expect(history.map((h) => h.projectId)).toEqual([newer.id, older.id]);
      expect(history.some((h) => h.projectId === projectB.id)).toBe(false);

      const newerEntry = history.find((h) => h.projectId === newer.id)!;
      expect(newerEntry.projectName).toBe("Nyere Projekt");
      expect(newerEntry.projectStatus).toBe("planned");
      expect(newerEntry.photoUrls).toEqual([]);
      expect(newerEntry.documents).toEqual([{ url: "https://blob.test/historik-a.pdf", filename: "historik.pdf" }]);

      const olderEntry = history.find((h) => h.projectId === older.id)!;
      expect(olderEntry.photoUrls).toEqual(["https://blob.test/historik-a.jpg"]);
      expect(olderEntry.documents).toEqual([]);
    } finally {
      await deleteAllPhotosForProject(older.id);
      await deleteAllDocumentsForProject(newer.id);
    }
  });
});
