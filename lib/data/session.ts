import { auth } from "@/auth";

export type AppSession = {
  user: {
    id: number;
    role: "owner" | "carpenter";
    organizationId: number;
    name?: string | null;
    email?: string | null;
    // Granted permission keys from the caller's custom role (see
    // lib/permissions.ts, lib/data/permissions.ts's hasPermission).
    // Optional rather than always-present: dozens of existing test files
    // build an AppSession by hand without it, and hasPermission treats a
    // missing value the same as an empty array - this field is purely
    // additive, never a breaking change to the existing type.
    permissionKeys?: string[];
  };
};

export async function requireSession(): Promise<AppSession> {
  const session = await auth();
  if (!session?.user) {
    throw new Error("Not authenticated");
  }
  return session as AppSession;
}

export async function requireOwnerSession(): Promise<AppSession> {
  const session = await requireSession();
  if (session.user.role !== "owner") {
    throw new Error("Not authorized: owner role required");
  }
  return session;
}
