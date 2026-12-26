"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/ui/toast";
import { assignRoleAction } from "@/app/(owner)/medarbejdere/actions";

export function RolePicker({
  employeeId,
  roles,
  currentRoleId,
}: {
  employeeId: number;
  roles: { id: number; name: string }[];
  currentRoleId: number | null;
}) {
  const [isPending, startTransition] = useTransition();
  const router = useRouter();
  const { showToast } = useToast();

  function handleChange(value: string) {
    const roleId = value === "" ? null : Number(value);
    startTransition(async () => {
      try {
        await assignRoleAction(employeeId, roleId);
        router.refresh();
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Kunne ikke tildele rolle", "error");
      }
    });
  }

  return (
    <select
      aria-label="Rolle"
      disabled={isPending}
      defaultValue={currentRoleId ?? ""}
      onChange={(e) => handleChange(e.target.value)}
      className="w-full bg-surface-container-lowest border border-outline-variant rounded-lg px-3 py-2 font-body-md text-body-md focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-shadow"
    >
      <option value="">Ingen (standard)</option>
      {roles.map((role) => (
        <option key={role.id} value={role.id}>
          {role.name}
        </option>
      ))}
    </select>
  );
}
