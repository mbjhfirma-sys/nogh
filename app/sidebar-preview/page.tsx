"use client";

import { useState } from "react";
import { Sidebar } from "@/components/sidebar";
import { SidebarV2 } from "@/components/sidebar-v2";

// Throwaway comparison page — not linked from any nav, not part of the
// product. Lets a fixed-positioned sidebar render inside a bounded box
// instead of the real viewport: a `transform` on an ancestor makes it the
// containing block for `position: fixed` descendants, which is what traps
// each sidebar inside its own preview frame here.
function Frame({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="relative h-[720px] w-full max-w-[280px] overflow-hidden rounded-2xl border border-outline-variant shadow-sm"
      style={{ transform: "translateZ(0)" }}
    >
      {children}
    </div>
  );
}

export default function SidebarPreviewPage() {
  const [collapsedA, setCollapsedA] = useState(false);
  const [collapsedB, setCollapsedB] = useState(false);

  return (
    <div className="min-h-screen bg-background p-10">
      <div className="mx-auto max-w-5xl">
        <h1 className="text-headline-sm font-bold text-on-surface">Sidebar: current vs. v2</h1>
        <p className="mt-2 max-w-2xl text-body-md text-on-surface-variant">
          Side by side, both with live collapse toggles. Nothing will show as the
          &quot;active&quot; nav row — that&apos;s detected from the real URL, and this
          page isn&apos;t one of the nav destinations. Everything else (colors, icon
          weight, tooltips, collapse behavior, avatar/logout) is the real component.
        </p>

        <div className="mt-8 grid grid-cols-1 gap-8 md:grid-cols-2">
          <div>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-title-md font-semibold text-on-surface">Current (sidebar.tsx)</h2>
              <button
                type="button"
                onClick={() => setCollapsedA((c) => !c)}
                className="rounded-full border border-outline-variant px-3 py-1 text-label-md text-on-surface-variant hover:bg-surface-container"
              >
                {collapsedA ? "Expand" : "Collapse"}
              </button>
            </div>
            <Frame>
              <Sidebar userName="Magnus" hasUnreadMessages collapsed={collapsedA} onToggleCollapse={() => setCollapsedA((c) => !c)} />
            </Frame>
          </div>

          <div>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-title-md font-semibold text-on-surface">Alternative (sidebar-v2.tsx)</h2>
              <button
                type="button"
                onClick={() => setCollapsedB((c) => !c)}
                className="rounded-full border border-outline-variant px-3 py-1 text-label-md text-on-surface-variant hover:bg-surface-container"
              >
                {collapsedB ? "Expand" : "Collapse"}
              </button>
            </div>
            <Frame>
              <SidebarV2 userName="Magnus" hasUnreadMessages collapsed={collapsedB} onToggleCollapse={() => setCollapsedB((c) => !c)} />
            </Frame>
          </div>
        </div>
      </div>
    </div>
  );
}
