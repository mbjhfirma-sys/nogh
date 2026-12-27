"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function DateRangePicker({ basePath, from, to }: { basePath: string; from: string; to: string }) {
  const router = useRouter();
  const [draftFrom, setDraftFrom] = useState(from);
  const [draftTo, setDraftTo] = useState(to);

  function applyRange() {
    router.push(`${basePath}?from=${draftFrom}&to=${draftTo}`);
  }

  return (
    <div className="flex items-end gap-2 flex-wrap">
      <label className="flex flex-col gap-1">
        <span className="font-label-md text-label-md text-on-surface-variant">Fra</span>
        <Input type="date" value={draftFrom} onChange={(e) => setDraftFrom(e.target.value)} />
      </label>
      <label className="flex flex-col gap-1">
        <span className="font-label-md text-label-md text-on-surface-variant">Til</span>
        <Input type="date" value={draftTo} onChange={(e) => setDraftTo(e.target.value)} />
      </label>
      <Button type="button" variant="secondary" onClick={applyRange}>
        Vis periode
      </Button>
    </div>
  );
}
