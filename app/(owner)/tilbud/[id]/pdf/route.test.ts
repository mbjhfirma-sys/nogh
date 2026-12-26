// The route renders a real PDF, which needs real Node streams/Buffer
// semantics - same reason as lib/quote-pdf.test.ts's own pragma.
// @vitest-environment node
import { describe, it, expect, vi, afterEach } from "vitest";
import { eq, inArray } from "drizzle-orm";

vi.mock("@/lib/data/session", () => ({ requireOwnerSession: vi.fn() }));

import { db } from "@/db";
import { organizations, quotes, quoteLineItems } from "@/db/schema";
import { createTestUser, deleteTestUser, createTestCustomer, deleteTestCustomer } from "@/db/test-helpers";
import { createQuote, createNewVersion } from "@/lib/data/quotes";
import { requireOwnerSession, type AppSession } from "@/lib/data/session";
import { GET } from "./route";

const cleanupQuotes: number[] = [];
const cleanupCustomers: number[] = [];
const cleanupUsers: number[] = [];
const cleanupOrgs: number[] = [];

afterEach(async () => {
  const quoteIds = cleanupQuotes.splice(0);
  if (quoteIds.length > 0) {
    await db.delete(quoteLineItems).where(inArray(quoteLineItems.quoteId, quoteIds));
    await db.delete(quotes).where(inArray(quotes.id, quoteIds));
  }
  for (const id of cleanupCustomers.splice(0)) await deleteTestCustomer(id);
  for (const id of cleanupUsers.splice(0)) await deleteTestUser(id);
  for (const id of cleanupOrgs.splice(0)) await db.delete(organizations).where(eq(organizations.id, id));
});

async function setupQuote() {
  // Its own organization, so a quoteNumber can't collide with one another
  // test file is creating in the shared default organization right now.
  const [org] = await db.insert(organizations).values({ name: "Org (owner quote pdf route.test)" }).returning();
  cleanupOrgs.push(org.id);
  const owner = await createTestUser({ role: "owner", organizationId: org.id });
  cleanupUsers.push(owner.id);
  const customer = await createTestCustomer({ organizationId: owner.organizationId });
  cleanupCustomers.push(customer.id);
  const session: AppSession = { user: { id: owner.id, role: "owner", organizationId: owner.organizationId } };
  const quote = await createQuote(session, {
    customerId: customer.id,
    title: "Tilbud til PDF",
    lineItems: [{ description: "Træ", quantity: 1, costPricePerUnit: 100, sellPricePerUnit: 150 }],
  });
  cleanupQuotes.push(quote.id);
  vi.mocked(requireOwnerSession).mockResolvedValue(session);
  return { session, quote };
}

function get(id: string) {
  return GET(new Request(`http://localhost/tilbud/${id}/pdf`), { params: Promise.resolve({ id }) });
}

async function expectPdf(response: Response) {
  expect(response.status).toBe(200);
  expect(response.headers.get("Content-Type")).toBe("application/pdf");
  const bytes = Buffer.from(await response.arrayBuffer());
  expect(bytes.subarray(0, 4).toString("latin1")).toBe("%PDF");
}

describe("GET /tilbud/[id]/pdf", () => {
  it("serves a draft quote's PDF, before any customer link exists", async () => {
    const { quote } = await setupQuote();
    await expectPdf(await get(String(quote.id)));
  });

  it("serves a rejected quote's PDF", async () => {
    const { quote } = await setupQuote();
    await db.update(quotes).set({ status: "rejected" }).where(eq(quotes.id, quote.id));
    await expectPdf(await get(String(quote.id)));
  });

  it("serves a superseded quote's PDF, even though its customer link is dead", async () => {
    const { session, quote } = await setupQuote();
    await db
      .update(quotes)
      .set({ status: "sent", accessToken: `tok-owner-pdf-${quote.id}` })
      .where(eq(quotes.id, quote.id));
    const v2 = await createNewVersion(session, quote.id);
    cleanupQuotes.push(v2.id);
    const [source] = await db.select().from(quotes).where(eq(quotes.id, quote.id));
    expect(source.accessToken).toBeNull();

    await expectPdf(await get(String(quote.id)));
  });

  it("returns 404 for another organization's quote and for a non-numeric id", async () => {
    const { quote } = await setupQuote();
    const [org] = await db.insert(organizations).values({ name: "Org B (owner quote pdf route.test)" }).returning();
    cleanupOrgs.push(org.id);
    vi.mocked(requireOwnerSession).mockResolvedValue({ user: { id: 0, role: "owner", organizationId: org.id } });

    expect((await get(String(quote.id))).status).toBe(404);
    expect((await get("abc")).status).toBe(404);
  });
});
