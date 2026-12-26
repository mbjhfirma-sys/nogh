import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { organizations, users } from "@/db/schema";
import { hashPassword } from "@/lib/password";
import { RESERVED_SLUGS, slugify } from "@/lib/slug";
import { normalizeEmail } from "@/lib/username";
import { seedDefaultRoles } from "./roles";

export type CreateOrganizationInput = {
  companyName: string;
  cvr?: string;
  address?: string;
  postalCode?: string;
  city?: string;
  ownerName: string;
  ownerEmail: string;
  ownerPassword: string;
};

/**
 * The signup form only collects a name/email/password for the owner, not a
 * separate login handle - but users.username is notNull and unique per
 * organization (see db/schema.ts), so one has to come from somewhere. Since
 * this user is always the first and only one in a brand-new organization,
 * there is no collision to check: any value that passes isValidUsername is
 * safe to insert as-is. Danish names routinely use æ/ø/å, which the
 * username pattern (a-z0-9_ only) rejects, so those are transliterated
 * rather than merely stripped (stripping "Åse" would otherwise collapse to
 * "se", losing the name entirely).
 */
function deriveUsername(name: string): string {
  const base = name
    .trim()
    .toLowerCase()
    .replace(/æ/g, "ae")
    .replace(/ø/g, "oe")
    .replace(/å/g, "aa")
    .replace(/[^a-z0-9]+/g, "");
  // isValidUsername requires at least 3 characters - pad rather than reject,
  // since a short/symbols-only name is still a valid person's name.
  return (base.length >= 3 ? base : `${base}bruger`).slice(0, 30);
}

/**
 * Looks up an organization's display name by its subdomain slug, for the
 * login page (middleware.ts's x-org-slug header, Task 5) to show before
 * anyone is signed in - no AppSession parameter, same pre-auth pattern as
 * createOrganizationWithOwner above.
 */
export async function getOrganizationNameBySlug(slug: string): Promise<string | null> {
  const [row] = await db.select({ name: organizations.name }).from(organizations).where(eq(organizations.slug, slug)).limit(1);
  return row?.name ?? null;
}

function isUniqueViolation(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  if ((err as { code?: unknown }).code === "23505") return true;
  const cause = (err as { cause?: unknown }).cause;
  return !!cause && typeof cause === "object" && (cause as { code?: unknown }).code === "23505";
}

/**
 * Self-serve account creation from the public /opret-konto flow: no
 * AppSession parameter, unlike every other lib/data function, because there
 * is no session yet - this is what creates the very first one for a brand
 * new firm. Creates one organizations row and its one owner user row.
 *
 * users.email is a plain global unique constraint (see db/schema.ts), and
 * auth.ts's authorize() looks a login up by bare email with no organization
 * scope - so an email collision here would be a real ambiguity at login
 * time, not just a per-tenant one. It must be rejected globally, which the
 * pre-check below (and the unique-violation fallback for a concurrent
 * signup racing it) both do.
 *
 * Atomicity: this codebase's drizzle-orm/neon-http driver has no
 * db.transaction support ("No transactions support in neon-http driver" -
 * see lib/data/extra-work.ts's updateExtraWorkCaseLocation for the same
 * constraint). db.batch is the real atomic mechanism here (one all-or-
 * nothing HTTP request to Neon), so the organization's id is reserved from
 * its sequence up front - the user insert needs it, and batched statements
 * can't reference each other's results - rather than reading it back from a
 * first, separately-committed insert. If the user insert fails, the
 * organization insert in the same batch never commits either.
 */
export async function createOrganizationWithOwner(input: CreateOrganizationInput) {
  const email = normalizeEmail(input.ownerEmail);

  const [existingEmail] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
  if (existingEmail) {
    throw new Error("E-mailadressen er allerede i brug");
  }

  if (input.cvr) {
    const [existingCvr] = await db
      .select({ id: organizations.id })
      .from(organizations)
      .where(eq(organizations.cvr, input.cvr))
      .limit(1);
    if (existingCvr) {
      throw new Error("Der findes allerede en konto med dette CVR-nummer");
    }
  }

  const addressLine = [input.address?.trim(), [input.postalCode?.trim(), input.city?.trim()].filter(Boolean).join(" ")]
    .filter((part) => part && part.length > 0)
    .join(", ");

  // Truncated to 55 chars: leaves headroom for a "-NNN" collision suffix
  // while staying well under the 63-character DNS label limit, so the
  // resulting subdomain is always a valid label.
  const baseSlug = slugify(input.companyName.trim()).slice(0, 55);
  let slug = baseSlug;
  for (let suffix = 2; ; suffix++) {
    const [existingSlug] = await db.select({ id: organizations.id }).from(organizations).where(eq(organizations.slug, slug)).limit(1);
    if (!existingSlug && !RESERVED_SLUGS.has(slug)) break;
    slug = `${baseSlug}-${suffix}`;
  }

  const username = deriveUsername(input.ownerName);
  const passwordHash = await hashPassword(input.ownerPassword);

  const reserved = await db.execute<{ nextval: string }>(sql`select nextval('organizations_id_seq') as nextval`);
  const organizationId = Number(reserved.rows[0].nextval);

  try {
    const [[organization], [user]] = await db.batch([
      db
        .insert(organizations)
        .values({
          id: organizationId,
          name: input.companyName.trim(),
          slug,
          cvr: input.cvr || null,
          address: addressLine || null,
        })
        .returning(),
      db
        .insert(users)
        .values({
          organizationId,
          name: input.ownerName.trim(),
          username,
          email,
          passwordHash,
          role: "owner",
        })
        .returning({ id: users.id, name: users.name, email: users.email, role: users.role, organizationId: users.organizationId }),
    ]);
    await seedDefaultRoles(organizationId);
    return { organization, user };
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new Error("E-mailadressen er allerede i brug");
    }
    throw err;
  }
}
