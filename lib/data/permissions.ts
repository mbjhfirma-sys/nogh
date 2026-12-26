import type { AppSession } from "./session";
import type { PermissionKey } from "@/lib/permissions";

/**
 * Synchronous - reads session.user.permissionKeys (loaded once per request
 * by auth.ts's jwt callback, same per-request DB-refresh pattern as
 * name/role/organizationId), never a fresh DB query, so call sites never
 * need to await this. Owner short-circuits before ever consulting
 * permissionKeys - an owner with no custom role (permissionKeys: []) must
 * still pass every check; ownership is never diminished by this system
 * (Review Focus / Global Constraints).
 */
export function hasPermission(session: AppSession, key: PermissionKey): boolean {
  if (session.user.role === "owner") return true;
  return (session.user.permissionKeys ?? []).includes(key);
}
