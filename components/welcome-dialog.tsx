"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { markWelcomeSeenAction } from "@/app/actions";
import { OrgLogo } from "@/components/org-logo";

export function WelcomeDialog({
  show,
  orgName,
  orgLogoUrl,
}: {
  show: boolean;
  orgName: string;
  orgLogoUrl: string | null;
}) {
  const [open, setOpen] = useState(show);

  if (!open) return null;

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
      <div className="bg-surface-container-lowest rounded-xl p-container-padding w-full max-w-md">
        <div className="flex items-start justify-between mb-4">
          <div className="w-11 h-11 rounded-lg bg-surface-container flex items-center justify-center">
            <OrgLogo name={orgName} logoUrl={orgLogoUrl} className="h-6 w-auto" />
          </div>
        </div>
        <h3 className="font-headline-md text-headline-md text-on-surface mb-2">Velkommen til appen</h3>
        <p className="font-body-lg text-body-lg text-on-surface-variant mb-6">
          Appen er nu helt klar til brug – registrer din tid, se dine projekter, og hold styr på det hele direkte
          herfra. Støder du på noget, der driller undervejs, så sig endelig til udvikleren, så bliver det rettet.
        </p>
        <div className="flex justify-end">
          <Button
            onClick={async () => {
              setOpen(false);
              await markWelcomeSeenAction();
            }}
          >
            Kom i gang
          </Button>
        </div>
      </div>
    </div>
  );
}
