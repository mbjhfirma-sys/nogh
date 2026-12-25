const USERNAME_PATTERN = /^[a-z0-9_]+$/;

/** Trim + lowercase so "Martin", "martin", "MARTIN" all resolve to one identity. */
export function normalizeUsername(input: string): string {
  return input.trim().toLowerCase();
}

/**
 * Trim + lowercase so "Jonas@Example.dk" and "jonas@example.dk" resolve to
 * the same login identity. Used both on write (createCarpenter,
 * updateOwnProfile) so the stored value and the plain unique constraint on
 * users.email are already normalized, and on lookup (auth.ts's authorize).
 */
export function normalizeEmail(input: string): string {
  return input.trim().toLowerCase();
}

export function isValidUsername(username: string): boolean {
  return username.length >= 3 && username.length <= 30 && USERNAME_PATTERN.test(username);
}
