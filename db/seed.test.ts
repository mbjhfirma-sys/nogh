import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import { eq, getTableName, inArray } from "drizzle-orm";
import { getTableConfig, type PgTable } from "drizzle-orm/pg-core";
import { db } from "./index";
import * as schema from "./schema";
import { organizations, users, projects } from "./schema";

// This file's own queries are deliberately unscoped by organizationId - that
// is the point, it is checking seed.ts's own output. It must not assume
// exclusive access to the dev database: other test files run concurrently
// against the same database and have their own fixture rows transiently
// alive, so this only asserts about rows seed.ts itself is known to have
// created (by their fixed, well-known identifiers), never about every row
// in these tables platform-wide.
const SEEDED_ORG_NAME = "Normann & Hansen (dev)";
const SEEDED_EMAILS = [
  "martin@normann-hansen.dk",
  "mads.jensen@normann-hansen.dk",
  "peter.hansen@normann-hansen.dk",
  "jonas.nielsen@normann-hansen.dk",
  "anders.larsen@normann-hansen.dk",
  "thomas.berg@normann-hansen.dk",
  "lars.moller@normann-hansen.dk",
];

describe("seed", () => {
  it("creates exactly one organization and scopes every seeded row to it", async () => {
    const [org] = await db.select().from(organizations).where(eq(organizations.name, SEEDED_ORG_NAME));
    expect(org).toBeDefined();

    const seededUsers = await db.select().from(users).where(inArray(users.email, SEEDED_EMAILS));
    expect(seededUsers).toHaveLength(SEEDED_EMAILS.length);
    expect(seededUsers.every((u) => u.organizationId === org.id)).toBe(true);

    const seededProjects = await db.select().from(projects).where(eq(projects.organizationId, org.id));
    expect(seededProjects.length).toBeGreaterThan(0);
  });

  // Read from the source rather than by running it: main() wipes the shared dev
  // database that every other test file is using at the same time.
  it("wipes the customer tables in an order their foreign keys allow", () => {
    const source = readFileSync(path.resolve(__dirname, "seed.ts"), "utf8");
    const deletedTables = [...source.matchAll(/await db\.delete\((\w+)\)/g)].map(
      ([, name]) => (schema as unknown as Record<string, PgTable>)[name]
    );
    const position = (table: PgTable) => deletedTables.findIndex((t) => getTableName(t) === getTableName(table));

    const customerTables = [
      schema.customers,
      schema.customerContacts,
      schema.customerAddresses,
      schema.customerNotes,
      schema.customerInquiries,
      schema.customerCommunications,
    ];
    // Tables that reference projects/users with no onDelete cascade/set-null,
    // so an explicit delete is the only thing standing between a populated
    // dev database and a foreign-key violation the next time someone runs
    // `npm run db:seed`/`npm run reset`. (scheduleActivity, timeEntryActivity,
    // materialRequests, messages and its children are deliberately NOT in
    // this list - every one of their project/user FKs is already declared
    // `onDelete: "cascade"` in db/schema.ts, so deleting projects/users alone
    // already removes them; listing them here too would just be redundant.)
    const mustBeExplicitlyDeleted = [
      ...customerTables,
      schema.projectPhotos,
      schema.projectDocuments,
      schema.projectNotes,
      schema.extraWorkCaseTags,
      schema.extraWorkCases,
      schema.externalContacts,
      schema.quotes,
      schema.quoteLineItems,
    ];
    for (const table of mustBeExplicitlyDeleted) {
      expect(position(table), `${getTableName(table)} is never deleted`).toBeGreaterThanOrEqual(0);
    }
    // Checked against every table seed.ts actually deletes, not a hardcoded
    // subset - so a future table added to the delete list is automatically
    // checked for FK-safe placement, the same gap that let projectPhotos/
    // projectDocuments/projectNotes/extraWorkCases/extraWorkCaseTags/
    // externalContacts go undetected despite every one of them referencing
    // projects (or, for extraWorkCaseTags, also extraWorkCases) with no
    // cascade.
    for (const table of deletedTables) {
      for (const foreignKey of getTableConfig(table).foreignKeys) {
        // A "cascade" or "set null" FK resolves itself when the referenced
        // row is deleted - ordering only matters for the default ("no
        // action"/restrict) behavior, which blocks the referenced row's
        // delete while this table still has a row pointing at it.
        if (foreignKey.onDelete === "cascade" || foreignKey.onDelete === "set null") continue;
        const referenced = foreignKey.reference().foreignTable;
        if (getTableName(referenced) === getTableName(table)) continue;
        expect(
          position(table),
          `${getTableName(table)} must be deleted before ${getTableName(referenced)}`
        ).toBeLessThan(position(referenced));
      }
    }
  });
});
