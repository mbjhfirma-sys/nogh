/**
 * Best-effort in-memory throttle for the public embeddable contact-form
 * endpoint, keyed by IP. Resets on cold start (serverless) - a courtesy
 * brake against casual form spam/scraping, same caveat as lib/login-rate-limit.ts.
 * Threshold/window picked for form spam (bursty, low-value submissions)
 * rather than login brute-forcing: 5 submissions per IP per 10 minutes.
 */
const MAX_SUBMISSIONS = 5;
const WINDOW_MS = 10 * 60 * 1000;

const submissions = new Map<string, { count: number; windowStart: number }>();

export function isRateLimited(ip: string): boolean {
  const entry = submissions.get(ip);
  if (!entry) return false;
  if (Date.now() - entry.windowStart > WINDOW_MS) return false;
  return entry.count >= MAX_SUBMISSIONS;
}

export function registerSubmission(ip: string): void {
  const now = Date.now();
  const entry = submissions.get(ip);
  if (!entry || now - entry.windowStart > WINDOW_MS) {
    submissions.set(ip, { count: 1, windowStart: now });
    return;
  }
  entry.count += 1;
}
