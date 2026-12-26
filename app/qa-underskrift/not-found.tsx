import type { Metadata } from "next";

// A 404 doesn't use the page's own generateMetadata, so without this the tab
// would show the root layout's title, which names one specific tenant.
export const metadata: Metadata = { title: "Kvalitetssikring", description: "Kvalitetssikring" };

// Shown for any token that matches no QA checklist - most often an old link
// whose report has since been replaced by a new version.
export default function QaChecklistNotFound() {
  return (
    <div className="min-h-screen bg-surface">
      <div className="max-w-3xl mx-auto px-container-padding py-12 space-y-2">
        <h1 className="font-headline-lg text-headline-lg text-on-surface">Rapporten findes ikke</h1>
        <p className="font-body-md text-body-md text-on-surface-variant">
          Linket virker ikke længere. Det kan skyldes, at rapporten er erstattet af en nyere version - se efter en nyere
          e-mail, eller kontakt virksomheden, der sendte den.
        </p>
      </div>
    </div>
  );
}
