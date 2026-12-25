import { describe, it, expect, vi, afterEach } from "vitest";
import { DrizzleQueryError, eq, inArray } from "drizzle-orm";
import * as XLSX from "xlsx";
import { db } from "@/db";
import { customers, organizations } from "@/db/schema";
import { createTestUser, deleteTestUser, deleteTestCustomer } from "@/db/test-helpers";
import { createCustomer, listCustomers } from "./data/customers";
import { importCustomersFromExcel } from "./customer-import";
import type { AppSession } from "./data/session";

// Real implementation by default; one test makes a single call fail.
vi.mock("./data/customers", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./data/customers")>();
  return { ...actual, createCustomer: vi.fn(actual.createCustomer) };
});

const cleanupUsers: number[] = [];
const cleanupCustomers: number[] = [];
const cleanupOrgs: number[] = [];

afterEach(async () => {
  for (const id of cleanupCustomers.splice(0)) await deleteTestCustomer(id);
  // Covers imported customers a failed assertion never got to register above.
  // Safe as an org-wide delete: these orgs are created by, and private to, this file.
  if (cleanupOrgs.length > 0) await db.delete(customers).where(inArray(customers.organizationId, cleanupOrgs));
  for (const id of cleanupUsers.splice(0)) await deleteTestUser(id);
  // Org last: the owner above still references its organization_id row
  // until its own delete has committed.
  for (const id of cleanupOrgs.splice(0)) await db.delete(organizations).where(eq(organizations.id, id));
});

function buildTestWorkbook(rows: unknown[][], numberFormats: Record<string, string> = {}): ArrayBuffer {
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  for (const [cell, format] of Object.entries(numberFormats)) sheet[cell].z = format;
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "Sheet1");
  // XLSX.write({ type: "array" }) returns a plain ArrayBuffer in this xlsx
  // version, not a Uint8Array - ".buffer" on it is undefined, not the data.
  return XLSX.write(workbook, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
}

const HEADER = ["Navn", "Type", "CVR", "Email", "Telefon", "Rabat %", "Note"];

async function ownerInOwnOrg(): Promise<AppSession> {
  const [org] = await db.insert(organizations).values({ name: "Customer Import Test Org" }).returning();
  cleanupOrgs.push(org.id);
  const owner = await createTestUser({ role: "owner", organizationId: org.id });
  cleanupUsers.push(owner.id);
  return { user: { id: owner.id, role: "owner", organizationId: org.id } };
}

async function importedDiscounts(session: AppSession): Promise<Record<string, number | null>> {
  const created = await listCustomers(session);
  cleanupCustomers.push(...created.map((c) => c.id));
  return Object.fromEntries(created.map((c) => [c.name, c.discountPercent]));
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

  it("reports a row whose save fails and still imports the rows after it", async () => {
    const session = await ownerInOwnOrg();
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(createCustomer).mockRejectedValueOnce(new Error("Databasen svarer ikke"));

    const results = await importCustomersFromExcel(
      session,
      buildTestWorkbook([HEADER, ["Fejler", "privat"], ["Lykkes", "privat"]])
    );
    consoleError.mockRestore();

    expect(results).toEqual([
      { row: 2, success: false, error: "Databasen svarer ikke" },
      { row: 3, success: true, customerName: "Lykkes" },
    ]);
    expect(Object.keys(await importedDiscounts(session))).toEqual(["Lykkes"]);
  });

  it("does not show raw SQL to the owner when the database rejects a row", async () => {
    const session = await ownerInOwnOrg();
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(createCustomer).mockRejectedValueOnce(new DrizzleQueryError("insert into customers", ["x"], new Error("boom")));

    const results = await importCustomersFromExcel(session, buildTestWorkbook([HEADER, ["Fejler", "privat"]]));
    consoleError.mockRestore();

    expect(results).toEqual([{ row: 2, success: false, error: "Kunden kunne ikke gemmes" }]);
  });

  it("reads percent-formatted cells, percent text, and Danish decimal commas as whole percentages", async () => {
    const session = await ownerInOwnOrg();
    const buffer = buildTestWorkbook(
      [
        HEADER,
        ["Procentcelle", "privat", "", "", "", 0.1],
        ["Procentcelle decimal", "privat", "", "", "", 0.07],
        ["Almindelig brøk", "privat", "", "", "", 0.5],
        ["Dansk komma", "privat", "", "", "", "10,5"],
        ["Procenttekst", "privat", "", "", "", "12,5 %"],
        ["Tal", "privat", "", "", "", 100],
        ["Procenttegn som tekst", "privat", "", "", "", 15],
      ],
      { F2: "0%", F3: "0.00%", F8: '0"%"' }
    );

    const results = await importCustomersFromExcel(session, buffer);

    expect(results.every((r) => r.success)).toBe(true);
    expect(await importedDiscounts(session)).toEqual({
      Procentcelle: 10,
      "Procentcelle decimal": 7,
      "Almindelig brøk": 0.5,
      "Dansk komma": 10.5,
      Procenttekst: 12.5,
      Tal: 100,
      "Procenttegn som tekst": 15,
    });
  });

  it("rejects a discount outside 0-100 instead of storing or clamping it", async () => {
    const session = await ownerInOwnOrg();
    const buffer = buildTestWorkbook(
      [
        HEADER,
        ["For høj", "privat", "", "", "", 500],
        ["For høj procentcelle", "privat", "", "", "", 1.5],
        ["Negativ", "privat", "", "", "", "-5"],
      ],
      { F3: "0%" }
    );

    const error = "Rabat skal være mellem 0 og 100";
    expect(await importCustomersFromExcel(session, buffer)).toEqual([
      { row: 2, success: false, error },
      { row: 3, success: false, error },
      { row: 4, success: false, error },
    ]);
    expect(await importedDiscounts(session)).toEqual({});
  });

  it("rejects a malformed CVR or email instead of saving a customer that can't later be edited", async () => {
    const session = await ownerInOwnOrg();
    const buffer = buildTestWorkbook([
      HEADER,
      ["Forkert CVR", "erhverv", "DK12345678", "", "", ""],
      ["Forkert email", "privat", "", "ikke-en-email", "", ""],
    ]);

    expect(await importCustomersFromExcel(session, buffer)).toEqual([
      { row: 2, success: false, error: "CVR skal være 8 cifre" },
      { row: 3, success: false, error: "Ugyldig e-mailadresse" },
    ]);
    expect(await importedDiscounts(session)).toEqual({});
  });
});
