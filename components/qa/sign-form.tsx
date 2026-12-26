"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { signQaChecklistAction } from "@/app/qa-underskrift/[token]/actions";

export function SignForm({ token }: { token: string }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit() {
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError("Angiv venligst dit navn");
      return;
    }

    setSubmitting(true);
    setError(null);
    const result = await signQaChecklistAction(token, trimmedName);
    setSubmitting(false);

    if (result.error) {
      setError(result.error);
      return;
    }
    router.refresh();
  }

  return (
    <div className="space-y-4 max-w-md">
      <h3 className="font-title-lg text-title-lg text-on-surface">Underskriv rapport</h3>
      <label className="block space-y-1">
        <span className="font-label-md text-label-md text-on-surface-variant">Dit navn</span>
        <Input value={name} onChange={(e) => setName(e.target.value)} disabled={submitting} />
      </label>
      {error && <p className="font-body-md text-body-md text-error">{error}</p>}
      <div className="flex justify-end">
        <Button type="button" onClick={handleSubmit} disabled={submitting}>
          {submitting ? "Underskriver…" : "Bekræft underskrift"}
        </Button>
      </div>
    </div>
  );
}
