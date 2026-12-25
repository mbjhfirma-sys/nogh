import { describe, it, expect, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import * as XLSX from "xlsx";
import { db } from "@/db";
import { organizations } from "@/db/schema";
import { createTestUser, deleteTestUser, deleteTestCustomer } from "@/db/test-helpers";
import { listCustomers } from "./data/customers";
import { importCustomersFromExcel } from "./customer-import";
import type { AppSession } from "./data/session";

const cleanupUsers: number[] = [];
const cleanupCustomers: number[] = [];
const cleanupOrgs: number[] = [];

afterEach(async () => {
  for (const id of cleanupCustomers.splice(0)) await deleteTestCustomer(id);
  for (const id of cleanupUsers.splice(0)) await deleteTestUser(id);
  // Org last: the owner above still references its organization_id row
  // until its own delete has committed.
  for (const id of cleanupOrgs.splice(0)) await db.delete(organizations).where(eq(organizations.id, id));
});

function buildTestWorkbook(rows: unknown[][]): ArrayBuffer {
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "Sheet1");
  // XLSX.write({ type: "array" }) returns a plain ArrayBuffer in this xlsx
  // version, not a Uint8Array - ".buffer" on it is undefined, not the data.
  return XLSX.write(workbook, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
}

describe("importCustomersFromExcel", () => {
  it("imports valid rows, skips an invalid one with its row number and reason, and creates no customer for it", async () => {
    // A dedicated organization, not the shared default one other test files
    // also use: this test's cleanup sweeps *every* customer listCustomers
    // returns (see below), which would otherwise risk catching - and
    // deleting - another concurrently-running test's customer under full
    // suite concurrency.
    const [org] = await db.insert(organizations).values({ name: "Customer Import Test Org" }).returning();
    cleanupOrgs.push(org.id);
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    cleanupUsers.push(owner.id);
    const session: AppSession = { user: { id: owner.id, role: "owner", organizationId: owner.organizationId } };
    const buffer = buildTestWorkbook([
      ["Navn", "Type", "CVR", "Email", "Telefon", "Rabat %", "Note"],
      ["Test A/S", "erhverv", "12345678", "a@test.dk", "12345678", "10", ""],
      ["", "privat", "", "", "", "", ""], // row 3: missing Navn
      ["Jens Jensen", "privat", "", "", "", "", ""],
    ]);

    const results = await importCustomersFromExcel(session, buffer);

    expect(results).toEqual([
      { row: 2, success: true, customerName: "Test A/S" },
      { row: 3, success: false, error: "Navn mangler" },
      { row: 4, success: true, customerName: "Jens Jensen" },
    ]);
    const created = await listCustomers(session);
    cleanupCustomers.push(...created.map((c) => c.id));
    expect(created).toHaveLength(2);
  });
});
