"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { clsx } from "clsx";
import { Logo, buttonClasses } from "./brand";
import { AreaIcon, PRODUCT_AREAS } from "./product-areas";

// Plain <a> for /#anchors on purpose: a native hash navigation fires
// `hashchange`, which ProductTabs listens to. next/link uses pushState.
const MORE_LINKS = [
  { href: "/#bonus", label: "Timemål og bonus", summary: "Se bonuspotentialet, mens projektet kører" },
  { href: "/#kvalitetssikring", label: "Fotodokumentation", summary: "Billeder af det, væggen skjuler bagefter" },
];

const navLink =
  "rounded-md px-3 py-2 transition-colors hover:text-mk-rust focus-visible:outline focus-visible:outline-2 focus-visible:outline-mk-rust";

export function SiteHeader() {
  const pathname = usePathname();
  const [productOpen, setProductOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  const productButtonRef = useRef<HTMLButtonElement>(null);
  const mobileButtonRef = useRef<HTMLButtonElement>(null);

  function closeAll() {
    setProductOpen(false);
    setMobileOpen(false);
  }

  useEffect(closeAll, [pathname]);

  useEffect(() => {
    if (!productOpen && !mobileOpen) return;
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      (mobileOpen ? mobileButtonRef : productButtonRef).current?.focus();
      closeAll();
    }
    function onPointer(event: PointerEvent) {
      if (!headerRef.current?.contains(event.target as Node)) closeAll();
    }
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [productOpen, mobileOpen]);

  return (
    <header ref={headerRef} className="sticky top-0 z-40 border-b border-mk-line bg-white">
      <div className="mx-auto flex h-[72px] max-w-[1240px] items-center px-5 md:px-8">
        <Link href="/" aria-label="Simpledesk, forside" className="mr-6 rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-mk-rust lg:mr-10">
          <Logo />
        </Link>

        <nav aria-label="Hovedmenu" className="hidden items-center gap-1 text-[16px] font-medium text-mk-ink lg:flex">
          <button
            ref={productButtonRef}
            type="button"
            aria-expanded={productOpen}
            aria-controls="produktmenu"
            onClick={() => setProductOpen((open) => !open)}
            className={clsx(navLink, "flex items-center gap-1.5", productOpen && "text-mk-rust")}
          >
            Produkt
            <svg viewBox="0 0 12 12" className={clsx("h-3 w-3 transition-transform duration-200", productOpen && "rotate-180")} fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
              <path d="M1.5 4 6 8.5 10.5 4" />
            </svg>
          </button>
          <a href="/#kom-i-gang" onClick={closeAll} className={navLink}>
            Kom i gang
          </a>
          <Link href="/priser" className={clsx(navLink, pathname === "/priser" && "text-mk-rust")} aria-current={pathname === "/priser" ? "page" : undefined}>
            Priser
          </Link>
          <a href="/#spoergsmaal" onClick={closeAll} className={navLink}>
            Spørgsmål
          </a>
        </nav>

        <div className="ml-auto flex items-center gap-2 sm:gap-3">
          <Link href="/login" className={clsx(navLink, "hidden text-[16px] font-medium text-mk-ink sm:block")}>
            Log ind
          </Link>
          <Link href="/opret-konto" className={buttonClasses("primary", "sm")}>
            Prøv gratis
          </Link>
          <button
            ref={mobileButtonRef}
            type="button"
            aria-expanded={mobileOpen}
            aria-controls="mobilmenu"
            aria-label={mobileOpen ? "Luk menu" : "Åbn menu"}
            onClick={() => setMobileOpen((open) => !open)}
            className="flex h-11 w-11 items-center justify-center rounded-md text-mk-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-mk-rust lg:hidden"
          >
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              {mobileOpen ? <path d="M5 5l14 14M19 5 5 19" /> : <path d="M3 7h18M3 12h18M3 17h18" />}
            </svg>
          </button>
        </div>
      </div>

      {productOpen && (
        <div id="produktmenu" className="mk-fade absolute inset-x-0 top-full hidden border-b border-mk-line bg-white shadow-[0_24px_40px_-24px_rgb(34_24_19/0.35)] lg:block" style={{ animationDuration: "150ms" }}>
          <div className="mx-auto grid max-w-[1240px] grid-cols-[1fr_300px] gap-10 px-8 py-8">
            <div className="grid grid-cols-2 gap-2">
              {PRODUCT_AREAS.map((area) => (
                <a key={area.id} href={`/#${area.id}`} onClick={closeAll} className="group flex gap-4 rounded-lg p-4 transition-colors hover:bg-mk-pine-light focus-visible:outline focus-visible:outline-2 focus-visible:outline-mk-rust">
                  <AreaIcon id={area.id} className="mt-0.5 h-6 w-6 shrink-0 text-mk-rust" />
                  <span>
                    <span className="block text-[17px] font-semibold text-mk-ink">{area.label}</span>
                    <span className="mt-0.5 block text-[15px] text-mk-body">{area.summary}</span>
                  </span>
                </a>
              ))}
            </div>
            <div className="flex flex-col justify-center gap-2 border-l border-mk-line pl-6">
              {MORE_LINKS.map((link) => (
                <a key={link.href} href={link.href} onClick={closeAll} className="rounded-lg p-4 transition-colors hover:bg-mk-pine-light focus-visible:outline focus-visible:outline-2 focus-visible:outline-mk-rust">
                  <span className="block text-[17px] font-semibold text-mk-ink">{link.label}</span>
                  <span className="mt-0.5 block text-[15px] text-mk-body">{link.summary}</span>
                </a>
              ))}
            </div>
          </div>
        </div>
      )}

      {mobileOpen && (
        <nav id="mobilmenu" aria-label="Mobilmenu" className="absolute inset-x-0 top-full max-h-[calc(100dvh-72px)] overflow-y-auto border-b border-mk-line bg-white px-5 pb-8 pt-2 text-[18px] font-medium text-mk-ink lg:hidden">
          {PRODUCT_AREAS.map((area) => (
            <a key={area.id} href={`/#${area.id}`} onClick={closeAll} className="flex items-center gap-3 border-b border-mk-line py-4">
              <AreaIcon id={area.id} className="h-5 w-5 text-mk-rust" />
              {area.label}
            </a>
          ))}
          <a href="/#kom-i-gang" onClick={closeAll} className="block border-b border-mk-line py-4">Kom i gang</a>
          <Link href="/priser" onClick={closeAll} className="block border-b border-mk-line py-4">Priser</Link>
          <a href="/#spoergsmaal" onClick={closeAll} className="block border-b border-mk-line py-4">Spørgsmål</a>
          <Link href="/login" onClick={closeAll} className="block py-4">Log ind</Link>
        </nav>
      )}
    </header>
  );
}
