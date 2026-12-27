import { eq } from "drizzle-orm";
import { db } from "./index";
import {
  users,
  projects,
  tasks,
  projectPhotos,
  projectDocuments,
  projectNotes,
  projectAssignments,
  materialRequests,
  organizations,
  customers,
  customerContacts,
  customerAddresses,
  roles,
  userCostRates,
  qaChecklists,
  qaChecklistItems,
  suppliers,
  supplierCatalogItems,
  purchaseOrders,
  purchaseOrderLineItems,
  supplierInvoices,
  supplierInvoiceLineItems,
  invoices,
  invoiceLineItems,
  payrollExports,
  apiKeys,
  webhookSubscriptions,
} from "./schema";
import { hashPassword } from "@/lib/password";

// Shared by createTestUser/createTestProject when no organizationId override
// is given: reuse the first organization if one exists (the common case -
// db/seed.ts already created one), otherwise create a minimal one so tests
// never depend on seeding having run first.
//
// Memoized per worker process: an unordered, uncached lookup here raced with
// concurrent test files creating/deleting organizations under full-suite
// concurrency - two sequential calls within the same test could resolve to
// two different "first" orgs, so a user and a project created moments apart
// in the same test ended up in different organizations ("Project not found").
// Ordering by id also makes the first-ever lookup deterministic rather than
// relying on Postgres's incidental physical scan order.
let cachedDefaultOrganizationId: number | null = null;

async function getDefaultOrganizationId(): Promise<number> {
  if (cachedDefaultOrganizationId !== null) return cachedDefaultOrganizationId;
  const [existing] = await db.select().from(organizations).orderBy(organizations.id).limit(1);
  if (existing) {
    cachedDefaultOrganizationId = existing.id;
    return existing.id;
  }
  const [created] = await db.insert(organizations).values({ name: "Test Org" }).returning();
  cachedDefaultOrganizationId = created.id;
  return created.id;
}

export async function createTestUser(
  overrides: Partial<{ name: string; username: string; email: string; role: "owner" | "carpenter"; organizationId: number }> = {}
) {
  const suffix = Math.random().toString(36).slice(2, 10);
  const organizationId = overrides.organizationId ?? (await getDefaultOrganizationId());
  const [user] = await db
    .insert(users)
    .values({
      organizationId,
      name: overrides.name ?? `Test User ${suffix}`,
      username: overrides.username ?? `test_${suffix}`,
      email: overrides.email ?? `test-${suffix}@example.com`,
      passwordHash: await hashPassword("test-password"),
      role: overrides.role ?? "carpenter",
    })
    .returning();
  return user;
}

export async function createTestProject(
  overrides: Partial<{
    name: string;
    address: string;
    status: "planned" | "active" | "completed";
    endDate: string;
    parentProjectId: number;
    organizationId: number;
  }> = {}
) {
  const organizationId = overrides.organizationId ?? (await getDefaultOrganizationId());
  const [project] = await db
    .insert(projects)
    .values({
      organizationId,
      name: overrides.name ?? "Test Project",
      address: overrides.address ?? "Test Address 1",
      status: overrides.status ?? "active",
      endDate: overrides.endDate,
      parentProjectId: overrides.parentProjectId,
    })
    .returning();
  return project;
}

export async function createTestCustomer(
  overrides: Partial<{ type: "private" | "business"; name: string; organizationId: number }> = {}
) {
  const suffix = Math.random().toString(36).slice(2, 10);
  const organizationId = overrides.organizationId ?? (await getDefaultOrganizationId());
  const [customer] = await db
    .insert(customers)
    .values({
      organizationId,
      type: overrides.type ?? "private",
      name: overrides.name ?? `Test Customer ${suffix}`,
    })
    .returning();
  return customer;
}

function isForeignKeyViolation(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  if ((err as { code?: unknown }).code === "23503") return true;
  const cause = (err as { cause?: unknown }).cause;
  return !!cause && typeof cause === "object" && (cause as { code?: unknown }).code === "23503";
}

export async function deleteTestUser(id: number) {
  // createProject now auto-assigns every active carpenter to a new top-level
  // project (see lib/data/projects.ts), so a throwaway test carpenter can be
  // swept into an unrelated, concurrently-running test's project without the
  // owning test knowing about it. Clearing any project_assignments row for
  // this user first - regardless of which project - handles that for every
  // test that doesn't already manage its own assignments explicitly (a
  // no-op for the ones that do).
  //
  // The two deletes below aren't transactional (this driver/codebase doesn't
  // use transactions), so a concurrent createProject can still insert a
  // fresh assignment row for this user in the gap between them. Retry a
  // few times rather than failing outright - the window a retry has to beat
  // is just "one more concurrent insert", not the original's.
  for (let attempt = 1; attempt <= 5; attempt++) {
    await db.delete(projectAssignments).where(eq(projectAssignments.userId, id));
    try {
      await db.delete(users).where(eq(users.id, id));
      return;
    } catch (err) {
      if (!isForeignKeyViolation(err) || attempt === 5) throw err;
    }
  }
}

export async function deleteTestProject(id: number) {
  await db.delete(projects).where(eq(projects.id, id));
}

// Line items first: purchaseOrderLineItems.purchaseOrderId cascades, but
// tests delete a purchase order directly by id for cleanup rather than going
// through deletePurchaseOrder (which only allows deleting a "draft" order),
// so this mirrors the cascade manually for any status.
export async function deleteTestPurchaseOrder(id: number) {
  await db.delete(purchaseOrderLineItems).where(eq(purchaseOrderLineItems.purchaseOrderId, id));
  await db.delete(purchaseOrders).where(eq(purchaseOrders.id, id));
}

// Line items first: supplierInvoiceLineItems.supplierInvoiceId cascades, but
// a test may want to delete a supplier invoice directly regardless of its
// duplicateOfId self-reference, so clear that first too (it has no onDelete,
// i.e. restrict).
export async function deleteTestSupplierInvoice(id: number) {
  await db.delete(supplierInvoiceLineItems).where(eq(supplierInvoiceLineItems.supplierInvoiceId, id));
  await db.update(supplierInvoices).set({ duplicateOfId: null }).where(eq(supplierInvoices.duplicateOfId, id));
  await db.delete(supplierInvoices).where(eq(supplierInvoices.id, id));
}

// Line items first: invoiceLineItems.invoiceId cascades, but a test may
// want to delete an invoice directly regardless of status, mirroring
// deleteTestPurchaseOrder/deleteTestSupplierInvoice's own convention.
export async function deleteTestInvoice(id: number) {
  await db.delete(invoiceLineItems).where(eq(invoiceLineItems.invoiceId, id));
  await db.delete(invoices).where(eq(invoices.id, id));
}

// payrollExportEntries.payrollExportId cascades, so deleting the export row
// alone takes its own entries with it - no separate line-item delete needed.
export async function deleteTestPayrollExport(id: number) {
  await db.delete(payrollExports).where(eq(payrollExports.id, id));
}

export async function deleteTestOrganization(id: number) {
  // createOrganizationWithOwner (and db/seed.ts) now also seed roles for
  // every organization (see lib/data/roles.ts's seedDefaultRoles). Neither
  // user_cost_rates.user_id nor users.custom_role_id cascades on delete
  // (see db/schema.ts): user_cost_rates before users (users is the
  // referenced side there), but users before roles (users is the
  // *referencing* side of custom_role_id - deleting a role still assigned
  // to a user would violate that FK the other way round).
  const orgUsers = await db.select({ id: users.id }).from(users).where(eq(users.organizationId, id));
  for (const user of orgUsers) {
    await db.delete(userCostRates).where(eq(userCostRates.userId, user.id));
  }
  // apiKeys.organizationId has no onDelete cascade (see db/schema.ts), so a
  // leftover key for this org would otherwise block the organizations delete below.
  await db.delete(apiKeys).where(eq(apiKeys.organizationId, id));
  // Same reasoning for webhookSubscriptions.organizationId - its own
  // deliveries cascade from this delete, so no separate webhookDeliveries
  // cleanup is needed here.
  await db.delete(webhookSubscriptions).where(eq(webhookSubscriptions.organizationId, id));
  await db.delete(users).where(eq(users.organizationId, id));
  await db.delete(roles).where(eq(roles.organizationId, id));
  // Customer-facing invoice line items, then invoices - organization-scoped
  // cleanup, same convention as every other table below.
  await db.delete(invoiceLineItems).where(eq(invoiceLineItems.organizationId, id));
  await db.delete(invoices).where(eq(invoices.organizationId, id));
  // Supplier invoice line items, then invoices (clearing self-referencing
  // duplicateOfId first), before purchase orders/suppliers - supplierInvoices
  // references both with no onDelete (restrict), same reasoning as
  // purchaseOrders.supplierId below.
  const orgInvoices = await db.select({ id: supplierInvoices.id }).from(supplierInvoices).where(eq(supplierInvoices.organizationId, id));
  for (const invoice of orgInvoices) {
    await db.delete(supplierInvoiceLineItems).where(eq(supplierInvoiceLineItems.supplierInvoiceId, invoice.id));
  }
  await db.update(supplierInvoices).set({ duplicateOfId: null }).where(eq(supplierInvoices.organizationId, id));
  await db.delete(supplierInvoices).where(eq(supplierInvoices.organizationId, id));
  // Purchase order line items, then purchase orders, before suppliers -
  // purchaseOrders.supplierId has no onDelete (restrict), so a lingering
  // order would block deleting its supplier below.
  await db.delete(purchaseOrderLineItems).where(eq(purchaseOrderLineItems.organizationId, id));
  await db.delete(purchaseOrders).where(eq(purchaseOrders.organizationId, id));
  // Catalog items before suppliers (supplierId has no onDelete cascade from
  // this direction when deleted by organizationId rather than by
  // supplierId - see lib/data/suppliers.ts's own deleteSupplier for the
  // normal per-supplier cascade).
  await db.delete(supplierCatalogItems).where(eq(supplierCatalogItems.organizationId, id));
  await db.delete(suppliers).where(eq(suppliers.organizationId, id));
  await db.delete(organizations).where(eq(organizations.id, id));
}

export async function deleteTestApiKey(id: number) {
  await db.delete(apiKeys).where(eq(apiKeys.id, id));
}

// webhookDeliveries.webhookSubscriptionId cascades (see db/schema.ts), so
// deleting the subscription is enough to clean up its deliveries too.
export async function deleteTestWebhookSubscription(id: number) {
  await db.delete(webhookSubscriptions).where(eq(webhookSubscriptions.id, id));
}

export async function deleteTestCustomer(id: number) {
  await db.delete(customerContacts).where(eq(customerContacts.customerId, id));
  await db.delete(customerAddresses).where(eq(customerAddresses.customerId, id));
  await db.delete(customers).where(eq(customers.id, id));
}

export async function deleteAllTasksForProject(projectId: number) {
  await db.delete(tasks).where(eq(tasks.projectId, projectId));
}

export async function deleteAllPhotosForProject(projectId: number) {
  await db.delete(projectPhotos).where(eq(projectPhotos.projectId, projectId));
}

export async function deleteAllDocumentsForProject(projectId: number) {
  await db.delete(projectDocuments).where(eq(projectDocuments.projectId, projectId));
}

export async function deleteAllNotesForProject(projectId: number) {
  await db.delete(projectNotes).where(eq(projectNotes.projectId, projectId));
}

export async function deleteAllAssignmentsForProject(projectId: number) {
  await db.delete(projectAssignments).where(eq(projectAssignments.projectId, projectId));
}

export async function deleteAllMaterialRequestsForProject(projectId: number) {
  await db.delete(materialRequests).where(eq(materialRequests.projectId, projectId));
}

// Items first: qaChecklistItems.checklistId has no onDelete cascade (unlike
// projectPhotos.checklistItemId, which is "set null"), so deleting a
// checklist while its items still reference it would fail the FK.
export async function deleteAllQaChecklistsForProject(projectId: number) {
  const rows = await db.select({ id: qaChecklists.id }).from(qaChecklists).where(eq(qaChecklists.projectId, projectId));
  for (const { id } of rows) {
    await db.delete(qaChecklistItems).where(eq(qaChecklistItems.checklistId, id));
  }
  await db.delete(qaChecklists).where(eq(qaChecklists.projectId, projectId));
}
