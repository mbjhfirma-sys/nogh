// crypto.randomUUID() is only available in secure contexts (HTTPS or
// localhost) - carpenters reach this app over plain HTTP via a LAN IP on
// their phones, where it's undefined and throws (see
// components/ui/toast.tsx's own comment on the same gap). Every idempotency
// key generated for the offline queue (a queued action's id, a note or
// photo replay's idempotencyKey) needs real UUID-strength uniqueness -
// unlike a toast id, these are written to a database unique constraint, so
// a cheap counter-based fallback isn't good enough. crypto.getRandomValues
// is never secure-context-gated, so it works everywhere randomUUID doesn't.
export function generateId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
