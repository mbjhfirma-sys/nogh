import { describe, it, expect, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { organizations, users } from "@/db/schema";
import { deleteTestOrganization } from "@/db/test-helpers";
import { createOrganizationWithOwner, getOrganizationNameBySlug } from "./organizations";
import { verifyPassword } from "@/lib/password";

const cleanupOrgs: number[] = [];

afterEach(async () => {
  for (const id of cleanupOrgs.splice(0)) await deleteTestOrganization(id);
});

function uniqueEmail(label: string): string {
  return `${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
}

const validInput = {
  companyName: "Test Firma ApS",
  ownerName: "Test Owner",
  ownerEmail: uniqueEmail("slug-default"),
  ownerPassword: "super-secret-1",
};

describe("createOrganizationWithOwner", () => {
  it("creates one organization row and one owner user row", async () => {
    const email = uniqueEmail("happy");
    const result = await createOrganizationWithOwner({
      companyName: "Testfirma ApS",
      cvr: "12345678",
      address: "Testvej 1",
      postalCode: "8000",
      city: "Aarhus C",
      ownerName: "Åse Testesen",
      ownerEmail: email,
      ownerPassword: "super-secret-1",
    });
    cleanupOrgs.push(result.organization.id);

    expect(result.organization.name).toBe("Testfirma ApS");
    expect(result.organization.cvr).toBe("12345678");
    expect(result.organization.address).toBe("Testvej 1, 8000 Aarhus C");
    expect(result.user.email).toBe(email);
    expect(result.user.role).toBe("owner");
    expect(result.user.organizationId).toBe(result.organization.id);

    const [dbUser] = await db.select().from(users).where(eq(users.id, result.user.id));
    expect(dbUser.organizationId).toBe(result.organization.id);
    expect(dbUser.username.length).toBeGreaterThanOrEqual(3);
    expect(await verifyPassword("super-secret-1", dbUser.passwordHash)).toBe(true);

    const [dbOrg] = await db.select().from(organizations).where(eq(organizations.id, result.organization.id));
    expect(dbOrg.name).toBe("Testfirma ApS");
  });

  it("works with only the required fields (no cvr/address)", async () => {
    const email = uniqueEmail("minimal");
    const result = await createOrganizationWithOwner({
      companyName: "Minimal ApS",
      ownerName: "Jens",
      ownerEmail: email,
      ownerPassword: "super-secret-1",
    });
    cleanupOrgs.push(result.organization.id);

    expect(result.organization.cvr).toBeNull();
    expect(result.organization.address).toBeNull();
  });

  it("derives a valid username from a name containing Danish letters", async () => {
    const email = uniqueEmail("danish-letters");
    const result = await createOrganizationWithOwner({
      companyName: "Ærøsk Tømrer ApS",
      ownerName: "Øyvind Åkerø",
      ownerEmail: email,
      ownerPassword: "super-secret-1",
    });
    cleanupOrgs.push(result.organization.id);

    const [dbUser] = await db.select().from(users).where(eq(users.id, result.user.id));
    expect(dbUser.username).toMatch(/^[a-z0-9_]+$/);
    expect(dbUser.username.length).toBeGreaterThanOrEqual(3);
  });

  it("rejects a duplicate email and leaves no orphaned organization row", async () => {
    const email = uniqueEmail("dup");
    const first = await createOrganizationWithOwner({
      companyName: "Første Firma ApS",
      ownerName: "Test Owner",
      ownerEmail: email,
      ownerPassword: "super-secret-1",
    });
    cleanupOrgs.push(first.organization.id);

    await expect(
      createOrganizationWithOwner({
        companyName: "Andet Firma ApS",
        ownerName: "Test Owner To",
        ownerEmail: email,
        ownerPassword: "super-secret-2",
      })
    ).rejects.toThrow("E-mailadressen er allerede i brug");

    const orphan = await db.select().from(organizations).where(eq(organizations.name, "Andet Firma ApS"));
    expect(orphan).toHaveLength(0);
  });

  it("rejects a duplicate CVR number", async () => {
    const first = await createOrganizationWithOwner({
      companyName: "CVR Første ApS",
      cvr: "87654321",
      ownerName: "Test Owner",
      ownerEmail: uniqueEmail("cvr1"),
      ownerPassword: "super-secret-1",
    });
    cleanupOrgs.push(first.organization.id);

    await expect(
      createOrganizationWithOwner({
        companyName: "CVR Andet ApS",
        cvr: "87654321",
        ownerName: "Test Owner",
        ownerEmail: uniqueEmail("cvr2"),
        ownerPassword: "super-secret-1",
      })
    ).rejects.toThrow("Der findes allerede en konto med dette CVR-nummer");

    const orphan = await db.select().from(organizations).where(eq(organizations.name, "CVR Andet ApS"));
    expect(orphan).toHaveLength(0);
  });

  it("derives a slug from the company name", async () => {
    const { organization } = await createOrganizationWithOwner({ ...validInput, companyName: "Hansen Tømrer ApS" });
    cleanupOrgs.push(organization.id);

    expect(organization.slug).toBe("hansen-toemrer-aps");
  });

  it("appends a numeric suffix when the derived slug is already taken", async () => {
    const first = await createOrganizationWithOwner({ ...validInput, companyName: "Byg A/S", ownerEmail: uniqueEmail("slug-collision-1") });
    cleanupOrgs.push(first.organization.id);

    const { organization } = await createOrganizationWithOwner({
      ...validInput,
      companyName: "Byg A/S",
      ownerEmail: uniqueEmail("slug-collision-2"),
    });
    cleanupOrgs.push(organization.id);

    // slugify (lib/slug.ts, Task 1) collapses "/" the same as any other
    // non-alphanumeric run - a single separator char between two letters
    // becomes one hyphen, same as the space before it - so "Byg A/S" slugs
    // to "byg-a-s", not "byg-as". Confirmed against lib/slug.test.ts's own
    // "collapses runs of punctuation to one hyphen" case.
    expect(organization.slug).toBe("byg-a-s-2");
  });

  it("suffixes a company name that slugifies to a reserved word instead of using it bare", async () => {
    const { organization } = await createOrganizationWithOwner({
      ...validInput,
      companyName: "Admin",
      ownerEmail: uniqueEmail("slug-reserved"),
    });
    cleanupOrgs.push(organization.id);

    expect(organization.slug).toBe("admin-2");
  });

  it("truncates a very long company name so the slug stays a valid DNS label", async () => {
    const longName = "Byggefirma ".repeat(10).trim(); // slugifies to well over 63 chars
    const { organization } = await createOrganizationWithOwner({
      ...validInput,
      companyName: longName,
      ownerEmail: uniqueEmail("slug-long"),
    });
    cleanupOrgs.push(organization.id);

    expect(organization.slug.length).toBeLessThanOrEqual(60);
  });
});

describe("getOrganizationNameBySlug", () => {
  it("returns the organization's name for a known slug", async () => {
    const { organization: testOrg } = await createOrganizationWithOwner({
      ...validInput,
      companyName: "Slug Lookup ApS",
      ownerEmail: uniqueEmail("slug-lookup"),
    });
    cleanupOrgs.push(testOrg.id);

    const name = await getOrganizationNameBySlug(testOrg.slug);
    expect(name).toBe(testOrg.name);
  });

  it("returns null for an unknown slug", async () => {
    const name = await getOrganizationNameBySlug("no-such-slug");
    expect(name).toBeNull();
  });
});
