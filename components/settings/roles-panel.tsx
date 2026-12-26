"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { createRoleAction, updateRoleAction, deleteRoleAction, type RoleGrantInput } from "@/app/(owner)/indstillinger/actions";
import { PERMISSION_KEYS, type PermissionKey } from "@/lib/permissions";

type Role = { id: number; name: string; grants: { key: string; scope: string | null }[] };

type GrantState = Record<PermissionKey, { checked: boolean; scope: "all" | "own" }>;

function defaultGrantState(grants: { key: string; scope: string | null }[] = []): GrantState {
  const state = {} as GrantState;
  for (const entry of PERMISSION_KEYS) {
    const existing = grants.find((g) => g.key === entry.key);
    state[entry.key] = {
      checked: !!existing,
      scope: (existing?.scope as "all" | "own" | null) ?? (entry.scope as "all" | "own" | null) ?? "all",
    };
  }
  return state;
}

function grantStateToInput(state: GrantState): RoleGrantInput[] {
  return PERMISSION_KEYS.filter((entry) => state[entry.key].checked).map((entry) => ({
    key: entry.key,
    scope: entry.scope !== null ? state[entry.key].scope : undefined,
  }));
}

function GrantPicker({ state, onChange, idPrefix }: { state: GrantState; onChange: (next: GrantState) => void; idPrefix: string }) {
  return (
    <div className="space-y-2">
      {PERMISSION_KEYS.map((entry) => {
        const current = state[entry.key];
        return (
          <div key={entry.key} className="flex items-center gap-3 flex-wrap">
            <label htmlFor={`${idPrefix}-${entry.key}`} className="flex items-center gap-2 font-body-md text-body-md text-on-surface">
              <input
                id={`${idPrefix}-${entry.key}`}
                type="checkbox"
                checked={current.checked}
                onChange={(e) => onChange({ ...state, [entry.key]: { ...current, checked: e.target.checked } })}
              />
              {entry.label}
            </label>
            {entry.scope !== null && current.checked && (
              <div className="flex items-center gap-3 font-label-md text-label-md text-on-surface-variant">
                <label className="flex items-center gap-1">
                  <input
                    type="radio"
                    name={`${idPrefix}-${entry.key}-scope`}
                    checked={current.scope === "all"}
                    onChange={() => onChange({ ...state, [entry.key]: { ...current, scope: "all" } })}
                  />
                  Alle
                </label>
                <label className="flex items-center gap-1">
                  <input
                    type="radio"
                    name={`${idPrefix}-${entry.key}-scope`}
                    checked={current.scope === "own"}
                    onChange={() => onChange({ ...state, [entry.key]: { ...current, scope: "own" } })}
                  />
                  Egne
                </label>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function ExistingRoleRow({ role }: { role: Role }) {
  const [grantState, setGrantState] = useState<GrantState>(() => defaultGrantState(role.grants));
  const [isPending, startTransition] = useTransition();
  const router = useRouter();
  const { showToast } = useToast();

  function handleGrantChange(next: GrantState) {
    setGrantState(next);
    startTransition(async () => {
      const result = await updateRoleAction(role.id, { grants: grantStateToInput(next) });
      if (result.error) showToast(result.error, "error");
      else router.refresh();
    });
  }

  function handleDelete() {
    startTransition(async () => {
      const result = await deleteRoleAction(role.id);
      if (result.error) showToast(result.error, "error");
      else {
        showToast("Rolle slettet");
        router.refresh();
      }
    });
  }

  return (
    <div className="bg-surface-container-lowest border border-surface-variant rounded-xl p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="font-body-md text-body-md text-on-surface font-semibold">{role.name}</p>
        <button
          type="button"
          disabled={isPending}
          onClick={handleDelete}
          aria-label={`Slet ${role.name}`}
          className="p-2 rounded-lg text-error hover:bg-error-container disabled:opacity-50 transition-colors"
        >
          <span className="material-symbols-outlined text-[18px]">delete</span>
        </button>
      </div>
      <GrantPicker state={grantState} onChange={handleGrantChange} idPrefix={`role-${role.id}`} />
    </div>
  );
}

export function RolesPanel({ roles }: { roles: Role[] }) {
  const [name, setName] = useState("");
  const [grantState, setGrantState] = useState<GrantState>(() => defaultGrantState());
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const router = useRouter();
  const { showToast } = useToast();

  function handleCreate() {
    startTransition(async () => {
      const result = await createRoleAction({ name, grants: grantStateToInput(grantState) });
      if (result.error) {
        setError(result.error);
      } else {
        setError(null);
        setName("");
        setGrantState(defaultGrantState());
        showToast("Rolle oprettet");
        router.refresh();
      }
    });
  }

  return (
    <div className="space-y-5">
      <h4 className="font-title-lg text-title-lg text-on-surface">Roller og rettigheder</h4>

      {roles.length === 0 ? (
        <p className="font-body-md text-body-md text-on-surface-variant">Ingen roller oprettet endnu.</p>
      ) : (
        <div className="space-y-3">
          {roles.map((role) => (
            <ExistingRoleRow key={role.id} role={role} />
          ))}
        </div>
      )}

      <div className="bg-surface-container-lowest border border-surface-variant rounded-xl p-4 space-y-3">
        <p className="font-label-md text-label-md text-on-surface-variant uppercase">Opret ny rolle</p>
        <Input placeholder="Navn på ny rolle" value={name} onChange={(e) => setName(e.target.value)} />
        <GrantPicker state={grantState} onChange={setGrantState} idPrefix="new-role" />
        {error && <p className="font-body-md text-body-md text-error">{error}</p>}
        <Button type="button" disabled={isPending || name.trim().length === 0} onClick={handleCreate}>
          Opret rolle
        </Button>
      </div>
    </div>
  );
}
