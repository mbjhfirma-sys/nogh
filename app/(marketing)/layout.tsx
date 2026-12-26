import Link from "next/link";
import { Fraunces, Schibsted_Grotesk } from "next/font/google";
import { Logo } from "@/components/marketing/brand";
import { PRODUCT_AREAS } from "@/components/marketing/product-areas";
import { SiteHeader } from "@/components/marketing/site-header";

// Loaded here rather than in the root layout, so the app shell never pays for
// fonts it does not use. Both are variable; Fraunces' optical-size axis gives
// large headlines their finer display cut.
const fraunces = Fraunces({ subsets: ["latin"], axes: ["opsz"], variable: "--font-fraunces" });
const schibsted = Schibsted_Grotesk({ subsets: ["latin"], variable: "--font-schibsted" });

const FOOTER_COLUMNS = [
  { title: "Produkt", links: PRODUCT_AREAS.map((area) => ({ href: `/#${area.id}`, label: area.label })) },
  {
    title: "I dybden",
    links: [
      { href: "/#etaper", label: "Etaper og blokke" },
      { href: "/#bonus", label: "Timemål og bonus" },
      { href: "/#kvalitetssikring", label: "Fotodokumentation" },
    ],
  },
  {
    title: "Priser",
    links: [
      { href: "/priser#planer", label: "Sammenlign planer" },
      { href: "/priser#beregner", label: "Beregn jeres pris" },
      { href: "/priser#spoergsmaal", label: "Spørgsmål om priser" },
    ],
  },
  {
    title: "Simpledesk",
    links: [
      { href: "/#om", label: "Hvad er Simpledesk?" },
      { href: "/#kom-i-gang", label: "Kom i gang" },
      { href: "/opret-konto", label: "Opret konto" },
      { href: "/login", label: "Log ind" },
    ],
  },
];

const footerLink = "text-[15px] text-white/75 underline-offset-4 transition-colors hover:text-white hover:underline";

/**
 * Shared chrome for every public/marketing page (/, /priser, /opret-konto).
 * Session gating happens per-page (the root page redirects a logged-in
 * visitor straight to their dashboard before this chrome ever renders for
 * them) - this layout itself is unauthenticated and has no session check.
 */
export default function MarketingLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={`${fraunces.variable} ${schibsted.variable} flex min-h-screen flex-col bg-white font-brand text-mk-ink`}>
      <a href="#indhold" className="sr-only z-50 rounded-md bg-mk-ink px-4 py-2 text-white focus:not-sr-only focus:fixed focus:left-4 focus:top-4">
        Gå til indhold
      </a>
      <SiteHeader />

      <main id="indhold" className="flex-1">{children}</main>

      <footer className="bg-mk-tar-deep text-white">
        <div className="mx-auto max-w-[1240px] px-5 py-16 md:px-8 md:py-20">
          <div className="grid gap-12 lg:grid-cols-[1.3fr_3fr]">
            <div>
              <Link href="/" aria-label="Simpledesk, forside" className="inline-block">
                <Logo inverted />
              </Link>
              <p className="mt-5 max-w-[26ch] text-[15px] leading-6 text-white/75">
                Ugeplan, timer og projekter for danske tømrervirksomheder.
              </p>
            </div>
            <nav aria-label="Sidefod" className="grid grid-cols-2 gap-x-6 gap-y-10 md:grid-cols-4">
              {FOOTER_COLUMNS.map((column) => (
                <div key={column.title}>
                  <h2 className="text-[15px] font-semibold">{column.title}</h2>
                  <ul className="mt-4 flex flex-col gap-3">
                    {column.links.map((link) => (
                      <li key={link.href}>
                        <a href={link.href} className={footerLink}>{link.label}</a>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </nav>
          </div>
          <div className="mt-16 flex flex-wrap justify-between gap-x-8 gap-y-2 border-t border-white/15 pt-6 text-[14px] text-white/65">
            <p>&copy; {new Date().getFullYear()} Simpledesk</p>
            <p>Data driftet i EU. Ingen binding.</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
