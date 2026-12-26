import { describe, it, expect, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { organizations, userCostRates } from "@/db/schema";
import { createTestUser, deleteTestUser } from "@/db/test-helpers";
import { setUserCostRate, getCurrentUserCostRate } from "./cost-rates";
import type { AppSession } from "./session";

const cleanupUsers: number[] = [];
const cleanupOrgs: number[] = [];

afterEach(async () => {
  for (const id of cleanupUsers.splice(0)) {
    await db.delete(userCostRates).where(eq(userCostRates.userId, id));
    await deleteTestUser(id);
  }
  for (const id of cleanupOrgs.splice(0)) await db.delete(organizations).where(eq(organizations.id, id));
});

async function createOrg(name: string) {
  const [org] = await db.insert(organizations).values({ name }).returning();
  cleanupOrgs.push(org.id);
  return org;
}

function ownerSession(user: { id: number; organizationId: number }): AppSession {
  return { user: { id: user.id, role: "owner", organizationId: user.organizationId } };
}
function carpenterSession(user: { id: number; organizationId: number }): AppSession {
  return { user: { id: user.id, role: "carpenter", organizationId: user.organizationId } };
}

describe("effective-dated cost rates", () => {
  it("setUserCostRate then getCurrentUserCostRate returns it", async () => {
    const org = await createOrg("Cost Rates Test Org A");
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    const carpenter = await createTestUser({ role: "carpenter", organizationId: org.id });
    cleanupUsers.push(owner.id, carpenter.id);
    const session = ownerSession(owner);

    await setUserCostRate(session, carpenter.id, { hourlyCostRate: 200, overheadPercent: 30, effectiveFrom: "2026-01-01" });

    const rate = await getCurrentUserCostRate(session, carpenter.id);
    expect(rate).toEqual({ hourlyCostRate: 200, overheadPercent: 30, effectiveFrom: "2026-01-01" });
  });

  it("picks the row with the LATER effectiveFrom regardless of insertion order", async () => {
    const org = await createOrg("Cost Rates Test Org B");
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    const carpenter = await createTestUser({ role: "carpenter", organizationId: org.id });
    cleanupUsers.push(owner.id, carpenter.id);
    const session = ownerSession(owner);

    // Later-dated row inserted FIRST, earlier-dated correction inserted
    // SECOND - the later-dated one must still win, since "current" is
    // resolved by effectiveFrom, never by insertion order.
    await setUserCostRate(session, carpenter.id, { hourlyCostRate: 250, overheadPercent: 35, effectiveFrom: "2026-01-15" });
    await setUserCostRate(session, carpenter.id, { hourlyCostRate: 200, overheadPercent: 30, effectiveFrom: "2026-01-01" });

    const rate = await getCurrentUserCostRate(session, carpenter.id);
    expect(rate).toEqual({ hourlyCostRate: 250, overheadPercent: 35, effectiveFrom: "2026-01-15" });
  });

  it("a rate with effectiveFrom in the future is not returned today", async () => {
    const org = await createOrg("Cost Rates Test Org C");
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    const carpenter = await createTestUser({ role: "carpenter", organizationId: org.id });
    cleanupUsers.push(owner.id, carpenter.id);
    const session = ownerSession(owner);

    await setUserCostRate(session, carpenter.id, { hourlyCostRate: 300, overheadPercent: 40, effectiveFrom: "2099-01-01" });

    const rate = await getCurrentUserCostRate(session, carpenter.id);
    expect(rate).toBeNull();
  });

  it("rejects a non-owner session", async () => {
    const org = await createOrg("Cost Rates Test Org D");
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    const carpenter = await createTestUser({ role: "carpenter", organizationId: org.id });
    cleanupUsers.push(owner.id, carpenter.id);

    await expect(
      setUserCostRate(carpenterSession(carpenter), carpenter.id, { hourlyCostRate: 200, overheadPercent: 30, effectiveFrom: "2026-01-01" })
    ).rejects.toThrow("Not authorized");
  });

  it("returns null for a user with no rate set", async () => {
    const org = await createOrg("Cost Rates Test Org E");
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    const carpenter = await createTestUser({ role: "carpenter", organizationId: org.id });
    cleanupUsers.push(owner.id, carpenter.id);

    const rate = await getCurrentUserCostRate(ownerSession(owner), carpenter.id);
    expect(rate).toBeNull();
  });
});
