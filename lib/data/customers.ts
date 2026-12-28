import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { customers, customerContacts, customerAddresses, projects, projectPhotos, projectDocuments } from "@/db/schema";
import type { AppSession } from "./session";

function requireOwner(session: AppSession) {
  if (session.user.role !== "owner") {
    throw new Error("Not authorized");
  }
}

/**
 * Same shape as projects.ts's requireProjectInOrganization: a caller-supplied
 * customerId with no join to check it otherwise. Checked up front so a
 * foreign customerId is rejected before any contact/address row is written.
 */
async function requireCustomerInOrganization(customerId: number, organizationId: number): Promise<void> {
  const [customer] = await db
    .select({ id: customers.id })
    .from(customers)
    .where(and(eq(customers.id, customerId), eq(customers.organizationId, organizationId)))
    .limit(1);
  if (!customer) throw new Error("Customer not found");
}

/**
 * Same shape as projects.ts's own requireCustomerAddressInOrganization: a
 * caller-supplied addressId with no join to check it otherwise. Duplicated
 * here rather than imported - same file-local convention as
 * requireCustomerInOrganization above.
 */
async function requireCustomerAddressInOrganization(addressId: number, organizationId: number): Promise<void> {
  const [address] = await db
    .select({ id: customerAddresses.id })
    .from(customerAddresses)
    .where(and(eq(customerAddresses.id, addressId), eq(customerAddresses.organizationId, organizationId)))
    .limit(1);
  if (!address) throw new Error("Not authorized");
}

export type Customer = {
  id: number;
  organizationId: number;
  type: "private" | "business";
  name: string;
  cvr: string | null;
  email: string | null;
  phone: string | null;
  discountPercent: number | null;
  discountNote: string | null;
  paymentTermsDays: number | null;
  createdAt: Date;
};

export type CustomerContact = {
  id: number;
  customerId: number;
  name: string;
  title: string | null;
  email: string | null;
  phone: string | null;
  isPrimary: boolean;
  createdAt: Date;
};

export type CustomerAddress = {
  id: number;
  customerId: number;
  label: string | null;
  address: string;
  isBilling: boolean;
  ean: string | null;
  latitude: number | null;
  longitude: number | null;
  createdAt: Date;
};

export type CustomerDetail = Customer & {
  contacts: CustomerContact[];
  addresses: CustomerAddress[];
  projects: { id: number; name: string; address: string; status: string }[];
};

export async function listCustomers(session: AppSession): Promise<Customer[]> {
  requireOwner(session);
  return db
    .select()
    .from(customers)
    .where(eq(customers.organizationId, session.user.organizationId))
    .orderBy(desc(customers.id));
}

export async function createCustomer(
  session: AppSession,
  data: {
    type: "private" | "business";
    name: string;
    cvr?: string;
    email?: string;
    phone?: string;
    discountPercent?: number;
    discountNote?: string;
    paymentTermsDays?: number;
  }
): Promise<Customer> {
  requireOwner(session);
  const name = data.name.trim();
  if (!name) throw new Error("Navn er påkrævet");

  const [created] = await db
    .insert(customers)
    .values({
      organizationId: session.user.organizationId,
      type: data.type,
      name,
      cvr: data.cvr,
      email: data.email,
      phone: data.phone,
      discountPercent: data.discountPercent,
      discountNote: data.discountNote,
      paymentTermsDays: data.paymentTermsDays,
    })
    .returning();
  return created;
}

/** In every update below, null clears an optional field and undefined leaves it as it is. */
export async function updateCustomer(
  session: AppSession,
  customerId: number,
  data: Partial<{
    type: "private" | "business";
    name: string;
    cvr: string | null;
    email: string | null;
    phone: string | null;
    discountPercent: number | null;
    discountNote: string | null;
    paymentTermsDays: number | null;
  }>
): Promise<Customer> {
  requireOwner(session);
  const name = data.name?.trim();
  if (name === "") throw new Error("Navn er påkrævet");

  const [updated] = await db
    .update(customers)
    .set({ ...data, name })
    .where(and(eq(customers.id, customerId), eq(customers.organizationId, session.user.organizationId)))
    .returning();
  if (!updated) throw new Error("Customer not found");
  return updated;
}

export async function getCustomerDetail(session: AppSession, customerId: number): Promise<CustomerDetail> {
  requireOwner(session);
  const [customer] = await db
    .select()
    .from(customers)
    .where(and(eq(customers.id, customerId), eq(customers.organizationId, session.user.organizationId)))
    .limit(1);
  if (!customer) throw new Error("Customer not found");

  const [contacts, addresses, customerProjects] = await Promise.all([
    db
      .select()
      .from(customerContacts)
      .where(
        and(eq(customerContacts.customerId, customerId), eq(customerContacts.organizationId, session.user.organizationId))
      )
      .orderBy(customerContacts.id),
    db
      .select()
      .from(customerAddresses)
      .where(
        and(
          eq(customerAddresses.customerId, customerId),
          eq(customerAddresses.organizationId, session.user.organizationId)
        )
      )
      .orderBy(customerAddresses.id),
    db
      .select({ id: projects.id, name: projects.name, address: projects.address, status: projects.status })
      .from(projects)
      .where(and(eq(projects.customerId, customerId), eq(projects.organizationId, session.user.organizationId))),
  ]);

  return { ...customer, contacts, addresses, projects: customerProjects };
}

export async function createCustomerContact(
  session: AppSession,
  customerId: number,
  data: { name: string; title?: string; email?: string; phone?: string; isPrimary?: boolean }
): Promise<CustomerContact> {
  requireOwner(session);
  await requireCustomerInOrganization(customerId, session.user.organizationId);

  const [created] = await db
    .insert(customerContacts)
    .values({
      organizationId: session.user.organizationId,
      customerId,
      name: data.name,
      title: data.title,
      email: data.email,
      phone: data.phone,
      isPrimary: data.isPrimary ?? false,
    })
    .returning();
  return created;
}

export async function updateCustomerContact(
  session: AppSession,
  contactId: number,
  data: Partial<{ name: string; title: string | null; email: string | null; phone: string | null; isPrimary: boolean }>
): Promise<CustomerContact> {
  requireOwner(session);
  const [updated] = await db
    .update(customerContacts)
    .set(data)
    .where(and(eq(customerContacts.id, contactId), eq(customerContacts.organizationId, session.user.organizationId)))
    .returning();
  if (!updated) throw new Error("Customer not found");
  return updated;
}

export async function createCustomerAddress(
  session: AppSession,
  customerId: number,
  data: { label?: string; address: string; isBilling?: boolean; ean?: string; latitude?: number; longitude?: number }
): Promise<CustomerAddress> {
  requireOwner(session);
  await requireCustomerInOrganization(customerId, session.user.organizationId);

  const [created] = await db
    .insert(customerAddresses)
    .values({
      organizationId: session.user.organizationId,
      customerId,
      label: data.label,
      address: data.address,
      isBilling: data.isBilling ?? false,
      ean: data.ean,
      latitude: data.latitude,
      longitude: data.longitude,
    })
    .returning();
  return created;
}

export async function updateCustomerAddress(
  session: AppSession,
  addressId: number,
  data: Partial<{
    label: string | null;
    address: string;
    isBilling: boolean;
    ean: string | null;
    latitude: number | null;
    longitude: number | null;
  }>
): Promise<CustomerAddress> {
  requireOwner(session);
  const [updated] = await db
    .update(customerAddresses)
    .set(data)
    .where(and(eq(customerAddresses.id, addressId), eq(customerAddresses.organizationId, session.user.organizationId)))
    .returning();
  if (!updated) throw new Error("Customer not found");
  return updated;
}

export async function listAddressesForCustomer(session: AppSession, customerId: number): Promise<CustomerAddress[]> {
  requireOwner(session);
  await requireCustomerInOrganization(customerId, session.user.organizationId);
  return db
    .select()
    .from(customerAddresses)
    .where(
      and(eq(customerAddresses.customerId, customerId), eq(customerAddresses.organizationId, session.user.organizationId))
    );
}

export type AddressHistoryEntry = {
  projectId: number;
  projectName: string;
  projectStatus: string;
  projectCreatedAt: Date;
  photoUrls: string[];
  documents: { url: string; filename: string }[];
};

/**
 * Every project that has ever pointed its customerAddressId at this address
 * ("Ejendomskort"/property card), newest first, with the photos/documents
 * logged against each one. Direct db joins to projectPhotos/projectDocuments,
 * same pattern as projects.ts's own getProjectActivity.
 */
export async function getAddressHistory(session: AppSession, addressId: number): Promise<AddressHistoryEntry[]> {
  requireOwner(session);
  await requireCustomerAddressInOrganization(addressId, session.user.organizationId);

  const addressProjects = await db
    .select({ id: projects.id, name: projects.name, status: projects.status, createdAt: projects.createdAt })
    .from(projects)
    .where(and(eq(projects.customerAddressId, addressId), eq(projects.organizationId, session.user.organizationId)))
    .orderBy(desc(projects.id));

  if (addressProjects.length === 0) return [];

  const projectIds = addressProjects.map((p) => p.id);

  const [photoRows, docRows] = await Promise.all([
    db
      .select({ projectId: projectPhotos.projectId, blobUrl: projectPhotos.blobUrl })
      .from(projectPhotos)
      .where(inArray(projectPhotos.projectId, projectIds)),
    db
      .select({ projectId: projectDocuments.projectId, blobUrl: projectDocuments.blobUrl, filename: projectDocuments.filename })
      .from(projectDocuments)
      .where(inArray(projectDocuments.projectId, projectIds)),
  ]);

  return addressProjects.map((project) => ({
    projectId: project.id,
    projectName: project.name,
    projectStatus: project.status,
    projectCreatedAt: project.createdAt,
    photoUrls: photoRows.filter((p) => p.projectId === project.id).map((p) => p.blobUrl),
    documents: docRows.filter((d) => d.projectId === project.id).map((d) => ({ url: d.blobUrl, filename: d.filename })),
  }));
}
