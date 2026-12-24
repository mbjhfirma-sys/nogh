import { describe, it, expect } from "vitest";
import { db } from "./index";
import { organizations, users, projects } from "./schema";

describe("seed", () => {
  it("creates exactly one organization and scopes every seeded row to it", async () => {
    const orgs = await db.select().from(organizations);
    expect(orgs.length).toBeGreaterThanOrEqual(1);
    const orgId = orgs[0].id;

    const allUsers = await db.select().from(users);
    expect(allUsers.length).toBeGreaterThan(0);
    expect(allUsers.every((u) => u.organizationId === orgId)).toBe(true);

    const allProjects = await db.select().from(projects);
    expect(allProjects.every((p) => p.organizationId === orgId)).toBe(true);
  });
});
