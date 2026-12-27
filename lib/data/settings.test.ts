import { describe, it, expect, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { organizations, users } from "@/db/schema";
import { createTestUser, deleteTestUser } from "@/db/test-helpers";
import {
  getCompanySettings,
  updateCompanySettings,
  updatePassword,
  getWeeklyHoursTarget,
  updateWeeklyHoursTarget,
  getBonusRatePerHour,
  updateBonusRatePerHour,
  getOwnProfile,
  updateOwnProfile,
  updateMyPhone,
  getOrganizationBranding,
  getPublicFormKey,
  regeneratePublicFormKey,
  getBillingRates,
  updateBillingRates,
} from "./settings";
import type { AppSession } from "./session";

const cleanupUsers: number[] = [];
const cleanupOrgs: number[] = [];

afterEach(async () => {
  for (const id of cleanupUsers.splice(0)) await deleteTestUser(id);
  // Orgs last: the users deleted above still reference their organization_id
  // row until that delete has committed.
  for (const id of cleanupOrgs.splice(0)) await db.delete(organizations).where(eq(organizations.id, id));
});

// Every test gets its own disposable organization rather than reusing the
// shared default one db/test-helpers.ts falls back to - unlike most other
// lib/data files, settings.ts mutates organization-level fields themselves
// (name, weeklyHoursTarget, bonusRatePerHour), and the shared default org in
// this dev database is the real "Normann & Hansen (dev)" row other worktrees'
// tests and the running dev app also read. Reusing it here would mean test
// runs corrupting that shared row instead of just creating disposable rows
// under it.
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

describe("company settings", () => {
  it("returns the caller's organization settings, defaulted, right after creation", async () => {
    const org = await createOrg("Settings Test Org A");
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    cleanupUsers.push(owner.id);

    const settings = await getCompanySettings(ownerSession(owner));
    expect(settings?.id).toBe(org.id);
    expect(settings?.name).toBe("Settings Test Org A");
    expect(settings?.weeklyHoursTarget).toBe(37);
    expect(settings?.bonusRatePerHour).toBe(25);
  });

  it("updates the organization's settings in place, never a different row", async () => {
    const org = await createOrg("Settings Test Org B");
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    cleanupUsers.push(owner.id);
    const session = ownerSession(owner);

    const updated = await updateCompanySettings(session, {
      name: "Settings Test Org B ApS",
      cvr: "DK12345678",
    });
    expect(updated.id).toBe(org.id);
    expect(updated.name).toBe("Settings Test Org B ApS");

    const updatedAgain = await updateCompanySettings(session, { name: "Settings Test Org B A/S" });
    expect(updatedAgain.id).toBe(org.id);
    expect(updatedAgain.name).toBe("Settings Test Org B A/S");
  });

  it("rejects a carpenter session", async () => {
    const org = await createOrg("Settings Test Org C");
    const carpenter = await createTestUser({ role: "carpenter", organizationId: org.id });
    cleanupUsers.push(carpenter.id);

    await expect(getCompanySettings(carpenterSession(carpenter))).rejects.toThrow("Not authorized");
    await expect(
      updateCompanySettings(carpenterSession(carpenter), { name: "X" })
    ).rejects.toThrow("Not authorized");
  });
});

describe("weekly hours target", () => {
  it("defaults to 37 for a freshly created organization", async () => {
    const org = await createOrg("Weekly Target Org A");
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    cleanupUsers.push(owner.id);

    expect(await getWeeklyHoursTarget(ownerSession(owner))).toBe(37);
  });

  it("updates the organization's weekly hours target without touching other fields", async () => {
    const org = await createOrg("Weekly Target Org B");
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    cleanupUsers.push(owner.id);
    const session = ownerSession(owner);

    await updateCompanySettings(session, { name: "Weekly Target Org B ApS", cvr: "DK12345678" });
    await updateWeeklyHoursTarget(session, 40);

    expect(await getWeeklyHoursTarget(session)).toBe(40);
    const settings = await getCompanySettings(session);
    expect(settings?.name).toBe("Weekly Target Org B ApS");
    expect(settings?.cvr).toBe("DK12345678");
  });

  it("lets a carpenter read the target but not change it", async () => {
    const org = await createOrg("Weekly Target Org C");
    const carpenter = await createTestUser({ role: "carpenter", organizationId: org.id });
    cleanupUsers.push(carpenter.id);
    const session = carpenterSession(carpenter);

    expect(await getWeeklyHoursTarget(session)).toBe(37);
    await expect(updateWeeklyHoursTarget(session, 40)).rejects.toThrow("Not authorized");
  });
});

describe("organization branding", () => {
  it("returns the organization's name and logoUrl for an owner session", async () => {
    const org = await createOrg("Branding Test Org A");
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    cleanupUsers.push(owner.id);

    const branding = await getOrganizationBranding(ownerSession(owner));
    expect(branding).toEqual({ name: org.name, logoUrl: null });
  });

  it("returns branding for a carpenter session too (shared, non-sensitive)", async () => {
    const org = await createOrg("Branding Test Org B");
    const carpenter = await createTestUser({ role: "carpenter", organizationId: org.id });
    cleanupUsers.push(carpenter.id);

    const branding = await getOrganizationBranding(carpenterSession(carpenter));
    expect(branding.name).toBe(org.name);
  });

  it("reflects a logoUrl once the owner sets one via updateCompanySettings", async () => {
    const org = await createOrg("Branding Test Org C");
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    cleanupUsers.push(owner.id);
    const session = ownerSession(owner);

    await updateCompanySettings(session, { name: org.name, logoUrl: "https://example.com/logo.png" });
    const branding = await getOrganizationBranding(session);
    expect(branding.logoUrl).toBe("https://example.com/logo.png");
  });
});

describe("bonus rate per hour", () => {
  it("defaults to 25 for a freshly created organization", async () => {
    const org = await createOrg("Bonus Rate Org A");
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    cleanupUsers.push(owner.id);

    expect(await getBonusRatePerHour(ownerSession(owner))).toBe(25);
  });

  it("updates the organization's bonus rate without touching other fields", async () => {
    const org = await createOrg("Bonus Rate Org B");
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    cleanupUsers.push(owner.id);
    const session = ownerSession(owner);

    await updateCompanySettings(session, { name: "Bonus Rate Org B ApS", cvr: "DK12345678" });
    await updateBonusRatePerHour(session, 30);

    expect(await getBonusRatePerHour(session)).toBe(30);
    const settings = await getCompanySettings(session);
    expect(settings?.name).toBe("Bonus Rate Org B ApS");
    expect(settings?.cvr).toBe("DK12345678");
  });

  it("accepts a non-integer rate", async () => {
    const org = await createOrg("Bonus Rate Org C");
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    cleanupUsers.push(owner.id);
    const session = ownerSession(owner);

    await updateBonusRatePerHour(session, 22.5);
    expect(await getBonusRatePerHour(session)).toBe(22.5);
  });

  it("lets a carpenter read the rate but not change it", async () => {
    const org = await createOrg("Bonus Rate Org D");
    const carpenter = await createTestUser({ role: "carpenter", organizationId: org.id });
    cleanupUsers.push(carpenter.id);
    const session = carpenterSession(carpenter);

    expect(await getBonusRatePerHour(session)).toBe(25);
    await expect(updateBonusRatePerHour(session, 40)).rejects.toThrow("Not authorized");
  });
});

describe("organization isolation", () => {
  it("reads its own organization's weekly hours target and bonus rate, not another organization's", async () => {
    const orgA = await createOrg("Isolation Org A");
    const ownerA = await createTestUser({ role: "owner", organizationId: orgA.id });
    cleanupUsers.push(ownerA.id);
    const orgB = await createOrg("Isolation Org B");
    const ownerB = await createTestUser({ role: "owner", organizationId: orgB.id });
    cleanupUsers.push(ownerB.id);
    const sessionA = ownerSession(ownerA);
    const sessionB = ownerSession(ownerB);

    await updateWeeklyHoursTarget(sessionA, 40);
    await updateBonusRatePerHour(sessionA, 30);
    await updateWeeklyHoursTarget(sessionB, 35);
    await updateBonusRatePerHour(sessionB, 20);

    expect(await getWeeklyHoursTarget(sessionA)).toBe(40);
    expect(await getBonusRatePerHour(sessionA)).toBe(30);
    expect(await getWeeklyHoursTarget(sessionB)).toBe(35);
    expect(await getBonusRatePerHour(sessionB)).toBe(20);
  });

  it("never changes another organization's same-shaped user when updating the caller's own profile, password, or phone", async () => {
    const orgA = await createOrg("Isolation Org C");
    const ownerA = await createTestUser({ role: "owner", organizationId: orgA.id });
    cleanupUsers.push(ownerA.id);
    const orgB = await createOrg("Isolation Org D");
    // Same role and a user row that otherwise looks just like ownerA's -
    // only the organization differs.
    const ownerB = await createTestUser({ role: "owner", organizationId: orgB.id });
    cleanupUsers.push(ownerB.id);
    const sessionA = ownerSession(ownerA);

    await updateOwnProfile(sessionA, {
      name: "Org A Owner Renamed",
      email: ownerA.email!,
      phone: "+45 11 11 11 11",
    });
    await updateMyPhone(sessionA, "+45 22 22 22 22");
    await updatePassword(sessionA, "test-password", "org-a-new-password");

    const [rowA] = await db.select().from(users).where(eq(users.id, ownerA.id));
    expect(rowA.name).toBe("Org A Owner Renamed");
    expect(rowA.phone).toBe("+45 22 22 22 22");

    const [rowB] = await db.select().from(users).where(eq(users.id, ownerB.id));
    expect(rowB.name).toBe(ownerB.name);
    expect(rowB.phone).toBe(ownerB.phone);
    expect(rowB.passwordHash).toBe(ownerB.passwordHash);
  });
});

describe("own profile", () => {
  it("reads and updates the caller's own name, email, and phone", async () => {
    const org = await createOrg("Own Profile Org A");
    const owner = await createTestUser({ role: "owner", organizationId: org.id, name: "Original Name" });
    cleanupUsers.push(owner.id);
    const session = ownerSession(owner);

    const before = await getOwnProfile(session);
    expect(before.name).toBe("Original Name");

    const updated = await updateOwnProfile(session, { name: "New Name", email: owner.email!, phone: "+45 20 00 00 00" });
    expect(updated.name).toBe("New Name");
    expect(updated.phone).toBe("+45 20 00 00 00");
  });

  it("rejects changing the email to one already used by another user, even in a different organization", async () => {
    const orgA = await createOrg("Own Profile Org B");
    const owner = await createTestUser({ role: "owner", organizationId: orgA.id });
    cleanupUsers.push(owner.id);
    const orgB = await createOrg("Own Profile Org C");
    const other = await createTestUser({ role: "carpenter", organizationId: orgB.id });
    cleanupUsers.push(other.id);

    await expect(updateOwnProfile(ownerSession(owner), { name: "X", email: other.email! })).rejects.toThrow(
      "E-mailadressen er allerede i brug"
    );
  });

  it("normalizes a newly-saved email to lowercase, so the owner isn't locked out of login on the next sign-in", async () => {
    const org = await createOrg("Own Profile Org Email Case");
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    cleanupUsers.push(owner.id);
    const mixedCaseEmail = `Mixed.Case.${Date.now()}@Example.DK`;

    const updated = await updateOwnProfile(ownerSession(owner), { name: "X", email: mixedCaseEmail });
    expect(updated.email).toBe(mixedCaseEmail.trim().toLowerCase());

    const [row] = await db.select({ email: users.email }).from(users).where(eq(users.id, owner.id));
    expect(row.email).toBe(mixedCaseEmail.trim().toLowerCase());
  });

  it("rejects a duplicate email that only differs by case from another user's", async () => {
    const orgA = await createOrg("Own Profile Org Email Case Dup A");
    const owner = await createTestUser({ role: "owner", organizationId: orgA.id });
    cleanupUsers.push(owner.id);
    const orgB = await createOrg("Own Profile Org Email Case Dup B");
    const other = await createTestUser({ role: "carpenter", organizationId: orgB.id, email: `case.dup.${Date.now()}@example.dk` });
    cleanupUsers.push(other.id);

    await expect(
      updateOwnProfile(ownerSession(owner), { name: "X", email: other.email!.toUpperCase() })
    ).rejects.toThrow("E-mailadressen er allerede i brug");
  });

  it("changes the caller's own username, normalized to lowercase", async () => {
    const org = await createOrg("Own Profile Org D");
    const owner = await createTestUser({ role: "owner", organizationId: org.id, username: "old_username" });
    cleanupUsers.push(owner.id);
    const session = ownerSession(owner);

    const updated = await updateOwnProfile(session, { name: "X", email: owner.email!, username: "NewUsername" });
    expect(updated.username).toBe("newusername");

    const after = await getOwnProfile(session);
    expect(after.username).toBe("newusername");
  });

  it("keeps the username unchanged when re-submitted as-is (case-insensitive)", async () => {
    const org = await createOrg("Own Profile Org E");
    const owner = await createTestUser({ role: "owner", organizationId: org.id, username: "same_name" });
    cleanupUsers.push(owner.id);
    const session = ownerSession(owner);

    const updated = await updateOwnProfile(session, { name: "X", email: owner.email!, username: "Same_Name" });
    expect(updated.username).toBe("same_name");
  });

  it("rejects an invalid username", async () => {
    const org = await createOrg("Own Profile Org F");
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    cleanupUsers.push(owner.id);

    await expect(
      updateOwnProfile(ownerSession(owner), { name: "X", email: owner.email!, username: "ab" })
    ).rejects.toThrow("Ugyldigt brugernavn");
  });

  it("rejects changing the username to one already used by another user in the same organization", async () => {
    const org = await createOrg("Own Profile Org G");
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    cleanupUsers.push(owner.id);
    const other = await createTestUser({ role: "carpenter", organizationId: org.id, username: "taken_username" });
    cleanupUsers.push(other.id);

    await expect(
      updateOwnProfile(ownerSession(owner), { name: "X", email: owner.email!, username: "taken_username" })
    ).rejects.toThrow("Brugernavnet er allerede i brug");
  });

  it("allows changing the username to one already used by a user in a different organization", async () => {
    const orgA = await createOrg("Own Profile Org H");
    const owner = await createTestUser({ role: "owner", organizationId: orgA.id });
    cleanupUsers.push(owner.id);
    const orgB = await createOrg("Own Profile Org I");
    const other = await createTestUser({ role: "carpenter", organizationId: orgB.id, username: "cross_org_username" });
    cleanupUsers.push(other.id);

    const updated = await updateOwnProfile(ownerSession(owner), {
      name: "X",
      email: owner.email!,
      username: "cross_org_username",
    });
    expect(updated.username).toBe("cross_org_username");
  });
});

describe("updatePassword", () => {
  it("changes the password when the current password is correct", async () => {
    const org = await createOrg("Update Password Org A");
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    cleanupUsers.push(owner.id);

    await updatePassword(ownerSession(owner), "test-password", "new-password-123");
    // No throw means success; a second change back confirms the new password round-trips
    // by requiring it as the "current" password this time.
    await expect(
      updatePassword(ownerSession(owner), "new-password-123", "another-password")
    ).resolves.toBeUndefined();
  });

  it("rejects an incorrect current password", async () => {
    const org = await createOrg("Update Password Org B");
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    cleanupUsers.push(owner.id);

    await expect(
      updatePassword(ownerSession(owner), "wrong-password", "new-password-123")
    ).rejects.toThrow("Forkert nuværende adgangskode");
  });

  it("lets a carpenter change their own password too", async () => {
    const org = await createOrg("Update Password Org C");
    const carpenter = await createTestUser({ role: "carpenter", organizationId: org.id });
    cleanupUsers.push(carpenter.id);

    await expect(
      updatePassword(carpenterSession(carpenter), "test-password", "new-password")
    ).resolves.toBeUndefined();
  });

  it("never touches another user's password, even one with a different role", async () => {
    const org = await createOrg("Update Password Org D");
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    cleanupUsers.push(owner.id);
    const carpenter = await createTestUser({ role: "carpenter", organizationId: org.id });
    cleanupUsers.push(carpenter.id);

    // The carpenter's own session can only ever change the carpenter's own row -
    // there is no userId parameter for a caller to substitute the owner's id into.
    await updatePassword(carpenterSession(carpenter), "test-password", "carpenter-new-pw");
    await expect(updatePassword(ownerSession(owner), "test-password", "owner-new-pw")).resolves.toBeUndefined();
  });
});

describe("updateMyPhone", () => {
  it("sets and clears the caller's own phone number", async () => {
    const org = await createOrg("Update My Phone Org A");
    const carpenter = await createTestUser({ role: "carpenter", organizationId: org.id });
    cleanupUsers.push(carpenter.id);
    const session = carpenterSession(carpenter);

    const set = await updateMyPhone(session, "+45 20 30 40 50");
    expect(set.phone).toBe("+45 20 30 40 50");
    expect((await getOwnProfile(session)).phone).toBe("+45 20 30 40 50");

    const cleared = await updateMyPhone(session, "   ");
    expect(cleared.phone).toBeNull();
  });
});

describe("public form key", () => {
  it("getPublicFormKey returns null until a key is generated", async () => {
    const org = await createOrg("Public Form Key Org A");
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    cleanupUsers.push(owner.id);

    expect(await getPublicFormKey(ownerSession(owner))).toBeNull();
  });

  it("regeneratePublicFormKey creates a new key, and a second call replaces it", async () => {
    const org = await createOrg("Public Form Key Org B");
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    cleanupUsers.push(owner.id);
    const session = ownerSession(owner);

    const first = await regeneratePublicFormKey(session);
    expect(await getPublicFormKey(session)).toBe(first);
    const second = await regeneratePublicFormKey(session);
    expect(second).not.toBe(first);
    expect(await getPublicFormKey(session)).toBe(second);
  });
});

describe("billing rates", () => {
  it("defaults to both null for a freshly created organization", async () => {
    const org = await createOrg("Billing Rate Org A");
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    cleanupUsers.push(owner.id);

    const rates = await getBillingRates(ownerSession(owner));
    expect(rates.defaultHourlyBillingRate).toBeNull();
    expect(rates.defaultMaterialMarkupPercent).toBeNull();
  });

  it("updates both rates together, without touching other fields", async () => {
    const org = await createOrg("Billing Rate Org B");
    const owner = await createTestUser({ role: "owner", organizationId: org.id });
    cleanupUsers.push(owner.id);
    const session = ownerSession(owner);

    await updateCompanySettings(session, { name: "Billing Rate Org B ApS" });
    await updateBillingRates(session, { defaultHourlyBillingRate: 450, defaultMaterialMarkupPercent: 15 });

    const rates = await getBillingRates(session);
    expect(rates.defaultHourlyBillingRate).toBe(450);
    expect(rates.defaultMaterialMarkupPercent).toBe(15);
    const settings = await getCompanySettings(session);
    expect(settings?.name).toBe("Billing Rate Org B ApS");
  });

  it("rejects a carpenter session on both get and update", async () => {
    const org = await createOrg("Billing Rate Org C");
    const carpenter = await createTestUser({ role: "carpenter", organizationId: org.id });
    cleanupUsers.push(carpenter.id);
    const session = carpenterSession(carpenter);

    await expect(getBillingRates(session)).rejects.toThrow("Not authorized");
    await expect(updateBillingRates(session, { defaultHourlyBillingRate: 100, defaultMaterialMarkupPercent: 10 })).rejects.toThrow("Not authorized");
  });
});
