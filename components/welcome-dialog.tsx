"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { markWelcomeSeenAction } from "@/app/actions";

export function WelcomeDialog({ show }: { show: boolean }) {
  const [open, setOpen] = useState(show);

  if (!open) return null;

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
      <div className="bg-surface-container-lowest rounded-xl p-container-padding w-full max-w-md">
        <div className="flex items-start justify-between mb-4">
          <div className="w-11 h-11 rounded-lg bg-surface-container flex items-center justify-center">
            <svg viewBox="0 0 32 32" width="24" height="24" role="img" aria-label="Simpledesk">
              <path
                d="M23 6 L11 6 Q7 6 7 10 Q7 14 11 14 L21 14 Q25 14 25 18 Q25 22 21 22 L9 22"
                fill="none"
                stroke="#221813"
                strokeWidth={5}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx="11" cy="14" r="2" fill="#b23a0e" />
              <circle cx="21" cy="22" r="2" fill="#b23a0e" />
            </svg>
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
