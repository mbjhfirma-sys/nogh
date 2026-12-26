/**
 * Turns an organization name into a URL-safe subdomain label.
 *
 * Lowercases, transliterates Danish letters (æ→ae, ø→oe, å→aa, the same
 * substitutions as deriveUsername in lib/data/organizations.ts), collapses
 * every run of characters outside [a-z0-9] into one hyphen, trims edge
 * hyphens, and falls back to "org" when nothing usable remains.
 *
 * No truncation and no numeric suffix: collision handling belongs to the
 * caller, which knows what "already taken" means for its own table.
 */
export function slugify(input: string): string {
  const slug = input
    .toLowerCase()
    .replace(/æ/g, "ae")
    .replace(/ø/g, "oe")
    .replace(/å/g, "aa")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "org";
}

/**
 * Subdomain labels that are reserved for infrastructure/phishing-risk reasons
 * and must never be handed out to a self-serve signup, even when a company
 * name happens to slugify to one of them (e.g. "Admin ApS" -> "admin").
 * "www" specifically can also never resolve to a tenant at all - see
 * lib/tenant-host.ts's NO_TENANT_HOSTS - so it would be a dead subdomain even
 * if allowed. Not exhaustive by design - a small sensible set, not an
 * attempt to enumerate every possible reserved word.
 */
export const RESERVED_SLUGS = new Set([
  "admin",
  "api",
  "app",
  "login",
  "mail",
  "signup",
  "www",
  "dashboard",
  "support",
  "help",
  "status",
  "blog",
  "docs",
]);
