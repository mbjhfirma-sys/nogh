/// <reference path="./types/next-auth.d.ts" />
import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { organizations, users, rolePermissions } from "@/db/schema";
import { verifyPassword } from "@/lib/password";
import { normalizeEmail } from "@/lib/username";
import { registerLoginFailure, isLockedOut } from "@/lib/login-rate-limit";
import { resolveSlugFromHost } from "@/lib/tenant-host";

// Exported standalone (rather than inlined in the Credentials() call below)
// so it can be unit-tested directly without going through a full NextAuth
// request/response cycle.
export async function authorize(
  credentials: Record<string, unknown> | undefined,
  request?: Request
): Promise<{ id: number; name: string; role: "owner" | "carpenter"; organizationId: number } | null> {
  const rawEmail = credentials?.email as string | undefined;
  const password = credentials?.password as string | undefined;
  if (!rawEmail || !password) return null;

  const email = normalizeEmail(rawEmail);
  if (isLockedOut(email)) return null;

  const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  const valid = user ? await verifyPassword(password, user.passwordHash) : false;
  if (!user || !valid) {
    registerLoginFailure(email);
    return null;
  }

  if (request) {
    const slug = resolveSlugFromHost(request.headers.get("host"));
    if (slug) {
      const [org] = await db.select().from(organizations).where(eq(organizations.slug, slug)).limit(1);
      if (!org || org.id !== user.organizationId) {
        registerLoginFailure(email);
        return null;
      }
    }
  }

  return { id: user.id, name: user.name, role: user.role, organizationId: user.organizationId };
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  trustHost: true,
  session: { strategy: "jwt" },
  pages: { signIn: "/login" },
  providers: [
    Credentials({
      credentials: {
        email: { label: "E-mail", type: "email" },
        password: { label: "Adgangskode", type: "password" },
      },
      authorize,
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
      }
      // Re-read name/role/organizationId from the DB on every request rather
      // than only at sign-in, so a profile edit (e.g. changing your display
      // name) shows up immediately instead of staying stale in the JWT until
      // the next login. This app is small enough (~10 users) that the extra
      // by-primary-key lookup per request is cheap.
      if (token.id) {
        const [dbUser] = await db
          .select({ name: users.name, role: users.role, organizationId: users.organizationId, customRoleId: users.customRoleId })
          .from(users)
          .where(eq(users.id, Number(token.id)))
          .limit(1);
        if (dbUser) {
          token.name = dbUser.name;
          token.role = dbUser.role;
          token.organizationId = dbUser.organizationId;
          // Granted permission keys from the caller's custom role, loaded
          // on every request alongside name/role/organizationId above - a
          // role/permission change takes effect on the very next request,
          // same freshness guarantee as those existing fields. Empty array
          // (not just for an owner, who never needs it - hasPermission
          // short-circuits on role first) when customRoleId is null, the
          // carpenter baseline.
          token.permissionKeys =
            dbUser.customRoleId == null
              ? []
              : (
                  await db
                    .select({ key: rolePermissions.permissionKey })
                    .from(rolePermissions)
                    .where(eq(rolePermissions.roleId, dbUser.customRoleId))
                ).map((r) => r.key);
        }
      }
      return token;
    },
    session({ session, token }) {
      // NextAuth v5 type system limitation: Session.user is typed as a sealed object
      // that doesn't match our augmentation. We assert the fields directly on the object.
      // token.id round-trips through the JWT as a string even though it's set from a
      // numeric user.id above - Number() here does a real conversion, not just a cast,
      // since every session.user.id === x check downstream (e.g. DirectThread's isMine)
      // depends on it actually being a number, not just typed as one.
      Object.assign(session.user, {
        id: Number(token.id),
        role: token.role as "owner" | "carpenter",
        organizationId: token.organizationId as number,
        permissionKeys: (token.permissionKeys as string[] | undefined) ?? [],
      });
      return session;
    },
  },
});
