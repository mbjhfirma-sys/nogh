const USERNAME_PATTERN = /^[a-z0-9_]+$/;

/** Trim + lowercase so "Martin", "martin", "MARTIN" all resolve to one identity. */
export function normalizeUsername(input: string): string {
  return input.trim().toLowerCase();
}

/**
 * Trim + lowercase so "Jonas@Example.dk" and "jonas@example.dk" resolve to
 * the same login identity. Unlike username, email isn't normalized at every
 * write site (e.g. settings.ts's company profile update stores it as typed),
 * so this normalizes on the lookup side instead.
 */
export function normalizeEmail(input: string): string {
  return input.trim().toLowerCase();
}

export function isValidUsername(username: string): boolean {
  return username.length >= 3 && username.length <= 30 && USERNAME_PATTERN.test(username);
}
