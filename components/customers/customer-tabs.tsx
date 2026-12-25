"use client";

import { useState, type ReactNode } from "react";

const TABS = [
  { id: "info", label: "Info" },
  { id: "kontakter", label: "Kontakter" },
  { id: "adresser", label: "Adresser" },
  { id: "noter", label: "Noter" },
  { id: "kommunikation", label: "Kommunikation" },
  { id: "projekter", label: "Projekter" },
] as const;

type TabId = (typeof TABS)[number]["id"];

export function CustomerTabs(props: Record<TabId, ReactNode>) {
  const [active, setActive] = useState<TabId>("info");

  return (
    <div>
      <div className="border-b border-surface-variant flex gap-6 overflow-x-auto">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActive(tab.id)}
            className={
              active === tab.id
                ? "font-title-lg text-title-lg text-primary pb-3 -mb-px border-b-2 border-primary shrink-0 whitespace-nowrap"
                : "font-title-lg text-title-lg text-on-surface-variant hover:text-primary pb-3 -mb-px border-b-2 border-transparent shrink-0 whitespace-nowrap"
            }
          >
            {tab.label}
          </button>
        ))}
      </div>
      <div className="pt-gutter">{props[active]}</div>
    </div>
  );
}
