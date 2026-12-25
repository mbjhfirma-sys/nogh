import { describe, it, expect, vi, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { organizations, users } from "@/db/schema";
import { deleteTestOrganization } from "@/db/test-helpers";
import { createTestUser, deleteTestUser } from "@/db/test-helpers";

const signInMock = vi.fn(async (...args: unknown[]) => undefined);
vi.mock("@/auth", () => ({ signIn: signInMock }));

const { signUpAction } = await import("./actions");

const cleanupOrgs: number[] = [];
const cleanupUsers: number[] = [];

afterEach(async () => {
  signInMock.mockClear();
  for (const id of cleanupUsers.splice(0)) await deleteTestUser(id);
  for (const id of cleanupOrgs.splice(0)) await deleteTestOrganization(id);
});

function uniqueEmail(label: string): string {
  return `${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
}

const baseInput = {
  companyName: "Testfirma ApS",
  name: "Test Owner",
  password: "super-secret-1",
  acceptedTerms: true,
};

describe("signUpAction", () => {
  it("rejects invalid input without touching the database or signing in", async () => {
    const result = await signUpAction({ ...baseInput, email: "not-an-email" });
    expect(result.error).toBeDefined();
    expect(signInMock).not.toHaveBeenCalled();
  });

  it("rejects when terms are not accepted", async () => {
    const email = uniqueEmail("terms");
    const result = await signUpAction({ ...baseInput, email, acceptedTerms: false });
    expect(result.error).toBeDefined();
    expect(signInMock).not.toHaveBeenCalled();
    const rows = await db.select().from(users).where(eq(users.email, email));
    expect(rows).toHaveLength(0);
  });

  it("creates the organization and owner, then signs in with the owner's credentials", async () => {
    const email = uniqueEmail("ok");
    const result = await signUpAction({ ...baseInput, email });
    expect(result.error).toBeUndefined();

    const [user] = await db.select().from(users).where(eq(users.email, email));
    expect(user).toBeDefined();
    cleanupOrgs.push(user.organizationId);

    expect(signInMock).toHaveBeenCalledTimes(1);
    expect(signInMock).toHaveBeenCalledWith("credentials", {
      email,
      password: baseInput.password,
      redirect: false,
    });
  });

  it("does not sign in and surfaces a clean error when the email is already taken", async () => {
    const existing = await createTestUser({ role: "owner" });
    cleanupUsers.push(existing.id);

    const result = await signUpAction({ ...baseInput, email: existing.email });
    expect(result.error).toBe("E-mailadressen er allerede i brug");
    expect(signInMock).not.toHaveBeenCalled();

    const orphan = await db.select().from(organizations).where(eq(organizations.name, "Testfirma ApS"));
    expect(orphan).toHaveLength(0);
  });
});
