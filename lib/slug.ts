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
