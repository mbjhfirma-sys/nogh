/** The four product areas. Shared by the nav menu, the tabs and the footer. */
export type AreaId = "planlaegning" | "timer" | "projekter" | "kunder";

export const PRODUCT_AREAS: { id: AreaId; label: string; summary: string }[] = [
  { id: "planlaegning", label: "Planlægning", summary: "Ugeplan for hele holdet med træk og slip" },
  { id: "timer", label: "Timer", summary: "Daglig registrering, som du godkender" },
  { id: "projekter", label: "Projekter", summary: "Etaper, blokke, fotos og ekstraarbejde" },
  { id: "kunder", label: "Kunder", summary: "Kundekartotek, henvendelser og opfølgning" },
];

const ICON_PATHS: Record<AreaId, React.ReactNode> = {
  planlaegning: <path d="M3 5h18v16H3zM3 10h18M9 10v11M15 10v11M8 2v5M16 2v5" />,
  timer: <path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l4 2.5" />,
  projekter: <path d="M2 11 12 3l10 8M5 9v12h14V9M12 3v18M5 15h14" />,
  kunder: <path d="M4 3h16v18H4zM9 10a3 3 0 1 0 6 0 3 3 0 0 0-6 0zM7.5 18c.6-2.4 2.3-3.5 4.5-3.5s3.9 1.1 4.5 3.5M2 8h4M2 16h4" />,
};

export function AreaIcon({ id, className }: { id: AreaId; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      {ICON_PATHS[id]}
    </svg>
  );
}
