"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLayoutEffect, useRef } from "react";
import { signOutAction } from "@/app/actions";
import { Avatar } from "@/components/ui/avatar";

type NavItem = { href: string; label: string; icon: string };
type NavGroup = { label: string | null; items: NavItem[] };

const NAV_GROUPS: NavGroup[] = [
  {
    label: null,
    items: [{ href: "/dashboard", label: "Dashboard", icon: "dashboard" }],
  },
  {
    label: "Arbejde",
    items: [
      { href: "/kalender", label: "Kalender", icon: "calendar_today" },
      { href: "/projekter", label: "Projekter", icon: "architecture" },
      { href: "/timer", label: "Timer", icon: "schedule" },
      { href: "/materialer", label: "Materialer", icon: "inventory_2" },
    ],
  },
  {
    label: "Team",
    items: [
      { href: "/medarbejdere", label: "Medarbejdere", icon: "group" },
      { href: "/beskeder", label: "Beskeder", icon: "chat" },
    ],
  },
];

const FOOTER_ITEMS: NavItem[] = [{ href: "/indstillinger", label: "Indstillinger", icon: "settings" }];

// Rest-state icons sit at a thin, drafting-line weight; the active/hovered glyph switches to a
// heavier filled variant. Set inline rather than via globals.css's shared .icon-fill class so this
// alternative design stays entirely self-contained in this one file.
const ICON_REST = { fontVariationSettings: "'FILL' 0, 'wght' 300, 'GRAD' 0, 'opsz' 20" };
const ICON_ON = { fontVariationSettings: "'FILL' 1, 'wght' 500, 'GRAD' 0, 'opsz' 20" };

function rowClasses(isActive: boolean, collapsed: boolean) {
  if (isActive) return "text-primary";
  // Expanded: the existing tinted hover (full-width row, label still visible).
  // Collapsed: the icon-only rail gets the same white pill the active row
  // gets, so hovering previews exactly what clicking would look like.
  return collapsed
    ? "text-on-primary-container hover:bg-primary-container/60 hover:text-on-primary lg:hover:bg-white lg:hover:text-primary"
    : "text-on-primary-container hover:bg-primary-container/60 hover:text-on-primary";
}

function tooltipClasses(collapsed: boolean) {
  return `absolute left-full top-1/2 ml-2 -translate-x-1 -translate-y-1/2 whitespace-nowrap rounded-lg bg-on-surface px-2.5 py-1.5 text-label-md font-medium text-white opacity-0 shadow-sm pointer-events-none transition-[opacity,transform] duration-150 ease-in-out z-50 hidden ${
    collapsed ? "lg:block lg:group-hover:opacity-100 lg:group-hover:translate-x-0" : ""
  }`;
}

export function SidebarV2({
  hasUnreadMessages = false,
  open = false,
  onClose,
  collapsed = false,
  onToggleCollapse,
  userName,
}: {
  hasUnreadMessages?: boolean;
  open?: boolean;
  onClose?: () => void;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  userName: string;
}) {
  const pathname = usePathname();
  const navListRef = useRef<HTMLDivElement>(null);
  const pillRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const container = navListRef.current;
    const pill = pillRef.current;
    if (!container || !pill) return;
    const active = container.querySelector<HTMLElement>('[aria-current="page"]');
    if (!active) {
      pill.style.opacity = "0";
      return;
    }
    const containerRect = container.getBoundingClientRect();
    const activeRect = active.getBoundingClientRect();
    pill.style.transform = `translateY(${activeRect.top - containerRect.top}px)`;
    pill.style.height = `${activeRect.height}px`;
    pill.style.opacity = "1";
  }, [pathname, collapsed]);

  return (
    <>
      {open && (
        <div
          className="fixed inset-0 bg-black/40 z-30 lg:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      <nav
        aria-label="Primær navigation"
        className={`fixed left-0 top-0 h-full w-64 bg-primary shadow-lg flex flex-col z-40 transition-[width,transform] duration-300 lg:translate-x-0 lg:z-20 ${
          open ? "translate-x-0" : "-translate-x-full"
        } ${collapsed ? "lg:w-20" : "lg:w-64"}`}
      >
        <div className="flex h-16 shrink-0 items-center justify-between gap-2 border-b border-on-primary/15 px-3">
          <Link
            href="/dashboard"
            onClick={onClose}
            aria-label="Dashboard"
            className="min-w-0 rounded-lg bg-on-primary p-1.5 shadow-sm"
          >
            <div className={`overflow-hidden transition-all duration-300 ${collapsed ? "lg:w-7" : ""}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/logo.svg" alt="Normann & Hansen" className="h-7 w-auto max-w-none" />
            </div>
          </Link>
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={collapsed ? "Fold sidebar ud" : "Fold sidebar sammen"}
            className="hidden lg:flex h-7 w-7 shrink-0 items-center justify-center rounded text-on-primary-container transition-colors hover:bg-primary-container hover:text-on-primary"
          >
            <svg
              className={`h-4 w-4 transition-transform ${collapsed ? "rotate-180" : ""}`}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              aria-hidden="true"
            >
              <path d="M15 18l-6-6 6-6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Luk menu"
            className="lg:hidden h-7 w-7 shrink-0 flex items-center justify-center rounded text-on-primary-container hover:bg-primary-container hover:text-on-primary"
          >
            <span className="material-symbols-outlined text-[20px]" style={ICON_REST}>
              close
            </span>
          </button>
        </div>

        <div className="shrink-0 px-3 pb-3 pt-3">
          <Link
            href="/projekter"
            onClick={onClose}
            aria-label="Nyt Projekt"
            className={`group relative flex items-center justify-center gap-2 rounded-lg bg-on-primary px-4 py-2.5 text-body-md font-semibold text-primary shadow-sm transition-colors hover:bg-primary-fixed ${
              collapsed ? "lg:px-0" : ""
            }`}
          >
            <span className="material-symbols-outlined text-[18px] shrink-0" style={ICON_ON}>
              add
            </span>
            <span className={collapsed ? "lg:hidden" : ""}>Nyt Projekt</span>
            <span aria-hidden="true" className={tooltipClasses(collapsed)}>
              Nyt Projekt
            </span>
          </Link>
        </div>

        <div ref={navListRef} className="relative flex-1 overflow-y-auto overflow-x-hidden px-2.5 pb-2 flex flex-col gap-0.5">
          <div
            ref={pillRef}
            style={{ opacity: 0 }}
            className="absolute left-2.5 right-2.5 rounded-lg bg-white -z-10 transition-[transform,height] duration-300"
          />
          {NAV_GROUPS.map((group, groupIndex) => (
            <div key={group.label ?? `group-${groupIndex}`} className={groupIndex > 0 ? "mt-4" : ""}>
              {group.label && (
                <div
                  className={`px-2.5 pb-1.5 text-label-md text-on-primary-container/70 ${
                    collapsed ? "lg:hidden" : ""
                  }`}
                >
                  {group.label}
                </div>
              )}
              <div className="flex flex-col gap-0.5">
                {group.items.map((item) => {
                  const isActive = pathname.startsWith(item.href);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={onClose}
                      aria-label={item.label}
                      aria-current={isActive ? "page" : undefined}
                      className={`group relative flex items-center gap-3 rounded-lg px-2.5 py-2.5 transition-colors duration-150 ${rowClasses(
                        isActive,
                        collapsed
                      )} ${collapsed ? "lg:justify-center" : ""}`}
                    >
                      <span
                        className="material-symbols-outlined text-[20px] shrink-0"
                        style={isActive ? ICON_ON : ICON_REST}
                      >
                        {item.icon}
                      </span>
                      <span className={`text-body-md font-medium truncate ${collapsed ? "lg:hidden" : ""}`}>
                        {item.label}
                      </span>
                      {item.href === "/beskeder" && hasUnreadMessages && (
                        <span
                          aria-label="Ulæste beskeder"
                          className={`ml-auto h-2 w-2 shrink-0 rounded-full bg-error ${
                            collapsed ? "lg:hidden" : ""
                          }`}
                        />
                      )}
                      <span aria-hidden="true" className={tooltipClasses(collapsed)}>
                        {item.label}
                      </span>
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        <div className="mt-auto shrink-0 border-t border-on-primary/15 px-2.5 pb-4 pt-3 flex flex-col gap-0.5">
          <div className={`flex items-center gap-2.5 px-2 py-1.5 mb-1 ${collapsed ? "lg:justify-center" : ""}`}>
            <div className="shrink-0 rounded-full ring-2 ring-on-primary/20">
              <Avatar name={userName} size={32} />
            </div>
            <div className={`min-w-0 flex-1 ${collapsed ? "lg:hidden" : ""}`}>
              <p className="truncate text-body-md font-medium leading-tight text-on-primary">{userName}</p>
              <p className="truncate text-label-md leading-tight text-on-primary-container/70">Ejer</p>
            </div>
          </div>
          {FOOTER_ITEMS.map((item) => {
            const isActive = pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onClose}
                aria-label={item.label}
                aria-current={isActive ? "page" : undefined}
                className={`group relative flex items-center gap-3 rounded-lg px-2.5 py-2.5 transition-colors duration-150 ${rowClasses(
                  isActive,
                  collapsed
                )} ${collapsed ? "lg:justify-center" : ""}`}
              >
                <span
                  className="material-symbols-outlined text-[20px] shrink-0"
                  style={isActive ? ICON_ON : ICON_REST}
                >
                  {item.icon}
                </span>
                <span className={`text-body-md font-medium truncate ${collapsed ? "lg:hidden" : ""}`}>
                  {item.label}
                </span>
                <span aria-hidden="true" className={tooltipClasses(collapsed)}>
                  {item.label}
                </span>
              </Link>
            );
          })}
          <form action={signOutAction}>
            <button
              type="submit"
              className={`group relative flex w-full items-center gap-3 rounded-lg px-2.5 py-2.5 transition-colors duration-150 ${rowClasses(
                false,
                collapsed
              )} ${collapsed ? "lg:justify-center" : ""}`}
            >
              <span className="material-symbols-outlined text-[20px] shrink-0" style={ICON_REST}>
                logout
              </span>
              <span className={`text-body-md font-medium truncate ${collapsed ? "lg:hidden" : ""}`}>Log ud</span>
              <span aria-hidden="true" className={tooltipClasses(collapsed)}>
                Log ud
              </span>
            </button>
          </form>
        </div>
      </nav>
    </>
  );
}
