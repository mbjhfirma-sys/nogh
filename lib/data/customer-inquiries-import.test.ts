import { describe, it, expect, afterEach } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { createTestUser, deleteTestUser } from "@/db/test-helpers";
import { customerInquiries, organizations } from "@/db/schema";
import { db } from "@/db";
import { parseInquiryCsv, bulkImportInquiries } from "./customer-inquiries-import";
import type { AppSession } from "./session";

const cleanupUsers: number[] = [];
const cleanupInquiries: number[] = [];

afterEach(async () => {
  const inquiryIds = cleanupInquiries.splice(0);
  if (inquiryIds.length > 0) {
    await db.delete(customerInquiries).where(inArray(customerInquiries.id, inquiryIds));
  }
  for (const id of cleanupUsers.splice(0)) await deleteTestUser(id);
});

describe("parseInquiryCsv", () => {
  it("parses a CSV with the expected headers", () => {
    const csv = "subject,contactName,contactEmail\nNyt tag,Jens Hansen,jens@example.dk";
    expect(parseInquiryCsv(csv)).toEqual([
      { subject: "Nyt tag", contactName: "Jens Hansen", contactEmail: "jens@example.dk" },
    ]);
  });

  it("a row missing the required subject column is still returned, for the caller to reject", () => {
    const csv = "subject,contactName\n,Jens Hansen";
    expect(parseInquiryCsv(csv)[0].subject).toBe("");
  });
});

describe("bulkImportInquiries", () => {
  it("rejects a non-owner session and creates no rows", async () => {
    const carpenter = await createTestUser({ role: "carpenter" });
    cleanupUsers.push(carpenter.id);
    const session: AppSession = { user: { id: carpenter.id, role: "carpenter", organizationId: carpenter.organizationId } };

    await expect(bulkImportInquiries(session, [{ subject: "X" }])).rejects.toThrow("Not authorized");
  });

  it("creates every valid row and reports the one invalid row by number", async () => {
    const owner = await createTestUser({ role: "owner" });
    cleanupUsers.push(owner.id);
    const session: AppSession = { user: { id: owner.id, role: "owner", organizationId: owner.organizationId } };

    const rows = [{ subject: "Nyt tag" }, { subject: "" }, { subject: "Ny carport" }];
    const result = await bulkImportInquiries(session, rows);
    expect(result.created).toBe(2);
    expect(result.failures).toEqual([{ row: 2, reason: expect.any(String) }]);

    const created = await db.select().from(customerInquiries).where(inArray(customerInquiries.subject, ["Nyt tag", "Ny carport"]));
    cleanupInquiries.push(...created.map((c) => c.id));
    expect(created.length).toBe(2);
  });

  it("imports more rows than fit in a single INSERT's bound-parameter limit, chunking the insert", async () => {
    // A disposable organization, not the shared default one the other tests
    // in this file reuse - this test's row count is scoped for cleanup by
    // organizationId, which must not sweep up any other concurrently-running
    // test's rows in the same org.
    const [org] = await db.insert(organizations).values({ name: `Inquiry Import Test Org ${Math.random().toString(36).slice(2, 8)}` }).returning();
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    const session: AppSession = { user: { id: owner.id, role: "owner", organizationId: org.id } };

    // Same 6-bound-params-per-row shape as catalog-import.test.ts's own
    // chunking test (organizationId, contactName, contactEmail,
    // contactPhone, subject, description) - one unchunked INSERT hits
    // Postgres's 65,535-parameter limit at 10,923 rows.
    // Every optional column filled in (not left undefined) - Drizzle omits
    // an undefined-valued column from the generated INSERT entirely rather
    // than binding it, so an all-undefined-except-subject row would bind far
    // fewer than 6 params/row and never actually exercise the limit below.
    const ROW_COUNT = 10923;
    const rows = Array.from({ length: ROW_COUNT }, (_, i) => ({
      subject: `Bulk inquiry ${i}`,
      contactName: "Jens Hansen",
      contactEmail: "jens@example.dk",
      contactPhone: "12345678",
      description: "Note",
    }));

    try {
      const result = await bulkImportInquiries(session, rows);
      expect(result.created).toBe(ROW_COUNT);
      expect(result.failures).toEqual([]);
    } finally {
      await db.delete(customerInquiries).where(eq(customerInquiries.organizationId, org.id));
      await deleteTestUser(owner.id);
      await db.delete(organizations).where(eq(organizations.id, org.id));
    }
  }, 60000);
});
