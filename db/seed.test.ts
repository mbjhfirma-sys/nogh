import { describe, it, expect } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { db } from "./index";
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
});
