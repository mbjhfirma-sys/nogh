import { describe, it, expect, afterEach } from "vitest";
import { inArray } from "drizzle-orm";
import { createTestUser, deleteTestUser } from "@/db/test-helpers";
import { customerInquiries } from "@/db/schema";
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
});
