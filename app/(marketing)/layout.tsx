import Link from "next/link";

/**
 * Shared chrome for every public/marketing page (/, /priser, /opret-konto).
 * Session gating happens per-page (the root page redirects a logged-in
 * visitor straight to their dashboard before this chrome ever renders for
 * them) - this layout itself is unauthenticated and has no session check.
 */
export default function MarketingLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-background text-on-background">
      <header className="sticky top-0 z-40 border-b border-outline-variant/60 bg-background/80 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-container-padding">
          <Link href="/" className="flex items-center gap-2 text-title-lg font-semibold text-on-background">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-tertiary text-on-tertiary font-serif">
              N
            </span>
            Nogh
          </Link>
          <nav className="hidden items-center gap-8 text-body-md text-on-surface-variant md:flex">
            <Link href="/priser" className="transition hover:text-on-background">
              Priser
            </Link>
          </nav>
          <div className="flex items-center gap-3">
            <Link href="/login" className="text-body-md text-on-surface-variant transition hover:text-on-background">
              Log ind
            </Link>
            <Link
              href="/opret-konto"
              className="rounded-lg bg-tertiary px-4 py-2 text-body-md font-medium text-on-tertiary transition hover:bg-tertiary-container"
            >
              Prøv gratis
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1">{children}</main>

      <footer className="border-t border-outline-variant/60">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-container-padding py-10 text-body-md text-on-surface-variant md:flex-row">
          <div className="flex items-center gap-2 font-medium text-on-background">
            <span className="flex h-6 w-6 items-center justify-center rounded-md bg-tertiary text-on-tertiary text-label-md font-serif">
              N
            </span>
            Nogh
          </div>
          <p>Bygget til tømrervirksomheder.</p>
          <p>&copy; {new Date().getFullYear()} Nogh</p>
        </div>
      </footer>
    </div>
  );
}
