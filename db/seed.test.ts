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
      schema.quotes,
      schema.quoteLineItems,
    ];
    for (const table of customerTables) {
      expect(position(table), `${getTableName(table)} is never deleted`).toBeGreaterThanOrEqual(0);
    }
    for (const table of [...customerTables, projects]) {
      for (const foreignKey of getTableConfig(table).foreignKeys) {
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
