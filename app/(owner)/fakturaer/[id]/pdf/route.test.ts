// The route renders a real PDF, which needs real Node streams/Buffer
// semantics - same reason as app/(owner)/tilbud/[id]/pdf/route.test.ts's
// own pragma.
// @vitest-environment node
import { describe, it, expect, vi, afterEach } from "vitest";
import { eq, inArray } from "drizzle-orm";

vi.mock("@/lib/data/session", () => ({ requireOwnerSession: vi.fn() }));

import { db } from "@/db";
import { organizations, invoices, invoiceLineItems } from "@/db/schema";
import { createTestUser, deleteTestUser, createTestCustomer, deleteTestCustomer } from "@/db/test-helpers";
import { requireOwnerSession, type AppSession } from "@/lib/data/session";
import { GET } from "./route";

const cleanupInvoices: number[] = [];
const cleanupCustomers: number[] = [];
const cleanupUsers: number[] = [];
const cleanupOrgs: number[] = [];

afterEach(async () => {
  const invoiceIds = cleanupInvoices.splice(0);
  if (invoiceIds.length > 0) {
    await db.delete(invoiceLineItems).where(inArray(invoiceLineItems.invoiceId, invoiceIds));
    await db.delete(invoices).where(inArray(invoices.id, invoiceIds));
  }
  for (const id of cleanupCustomers.splice(0)) await deleteTestCustomer(id);
  for (const id of cleanupUsers.splice(0)) await deleteTestUser(id);
  for (const id of cleanupOrgs.splice(0)) await db.delete(organizations).where(eq(organizations.id, id));
});

async function setupInvoice(status: "draft" | "sent" | "paid" | "overdue" | "void" = "draft") {
  // Its own organization, so an invoiceNumber can't collide with one another
  // test file is creating in the shared default organization right now.
  const [org] = await db.insert(organizations).values({ name: "Org (owner invoice pdf route.test)" }).returning();
  cleanupOrgs.push(org.id);
  const owner = await createTestUser({ role: "owner", organizationId: org.id });
  cleanupUsers.push(owner.id);
  const customer = await createTestCustomer({ organizationId: owner.organizationId });
  cleanupCustomers.push(customer.id);
  const session: AppSession = { user: { id: owner.id, role: "owner", organizationId: owner.organizationId } };

  const [invoice] = await db
    .insert(invoices)
    .values({
      organizationId: owner.organizationId,
      customerId: customer.id,
      invoiceNumber: `F-2026-${Math.floor(Math.random() * 100000)}`,
      status,
    })
    .returning();
  cleanupInvoices.push(invoice.id);
  await db.insert(invoiceLineItems).values({
    organizationId: owner.organizationId,
    invoiceId: invoice.id,
    position: 1,
    description: "Træ",
    quantity: 1,
    costPricePerUnit: 100,
    sellPricePerUnit: 150,
  });

  vi.mocked(requireOwnerSession).mockResolvedValue(session);
  return { session, invoice };
}

function get(id: string) {
  return GET(new Request(`http://localhost/fakturaer/${id}/pdf`), { params: Promise.resolve({ id }) });
}

async function expectPdf(response: Response) {
  expect(response.status).toBe(200);
  expect(response.headers.get("Content-Type")).toBe("application/pdf");
  const bytes = Buffer.from(await response.arrayBuffer());
  expect(bytes.subarray(0, 4).toString("latin1")).toBe("%PDF");
}

describe("GET /fakturaer/[id]/pdf", () => {
  it("serves a draft invoice's PDF, before any customer link exists", async () => {
    const { invoice } = await setupInvoice("draft");
    await expectPdf(await get(String(invoice.id)));
  });

  it("serves a sent invoice's PDF", async () => {
    const { invoice } = await setupInvoice("sent");
    await expectPdf(await get(String(invoice.id)));
  });

  it("serves a paid invoice's PDF", async () => {
    const { invoice } = await setupInvoice("paid");
    await expectPdf(await get(String(invoice.id)));
  });

  it("returns 404 for another organization's invoice and for a non-numeric id", async () => {
    const { invoice } = await setupInvoice("draft");
    const [org] = await db.insert(organizations).values({ name: "Org B (owner invoice pdf route.test)" }).returning();
    cleanupOrgs.push(org.id);
    vi.mocked(requireOwnerSession).mockResolvedValue({ user: { id: 0, role: "owner", organizationId: org.id } });

    expect((await get(String(invoice.id))).status).toBe(404);
    expect((await get("abc")).status).toBe(404);
  });
});
