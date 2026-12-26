// The fixed permission-key catalog for the additive custom-role system (see
// lib/data/roles.ts, lib/data/permissions.ts). Deliberately code-defined
// rather than a DB table/enum, so a later roadmap phase that needs a new
// right only adds an entry here - no migration required.
export const PERMISSION_KEYS = [
  { key: "economy.view", label: "Se økonomi", scope: null },
  { key: "assignments.manage", label: "Administrer tildelinger", scope: "all" },
  { key: "schedule.manage", label: "Administrer planlægning", scope: "all" },
  { key: "hours.approve", label: "Godkend timer", scope: "all" },
] as const satisfies readonly { key: string; label: string; scope: "all" | "own" | null }[];

export type PermissionKey = (typeof PERMISSION_KEYS)[number]["key"];
