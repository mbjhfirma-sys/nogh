import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Priser",
  description:
    "Priser for Nogh – projekt- og arbejdsstyring til tømrervirksomheder. Betal pr. aktiv tømrer, uden binding.",
};

type PricingTier = {
  id: string;
  name: string;
  seatRange: string;
  description: string;
  basePricePerMonth: number;
  pricePerActiveCarpenter: number;
  highlighted: boolean;
  ctaLabel: string;
  featuresIntro: string | null;
  features: string[];
};

/**
 * Illustrative placeholder pricing — not approved, real-world numbers.
 * Replace basePricePerMonth / pricePerActiveCarpenter with approved DKK
 * amounts before this page ships to production.
 */
const PRICING_TIERS: PricingTier[] = [
  {
    id: "handvaerker",
    name: "Håndværker",
    seatRange: "1–4 aktive tømrere",
    description: "Til enkeltmandsfirmaet og det lille sjak.",
    basePricePerMonth: 399,
    pricePerActiveCarpenter: 149,
    highlighted: false,
    ctaLabel: "Vælg Håndværker",
    featuresIntro: null,
    features: [
      "Ugekalender med træk-og-slip-vagter",
      "Projekter opdelt i etaper og blokke",
      "Daglig timeregistrering med godkendelse",
      "Kvalitetssikring med fotodokumentation",
      "Materialeliste pr. projekt",
    ],
  },
  {
    id: "vaerksted",
    name: "Værksted",
    seatRange: "5–15 aktive tømrere",
    description: "Til firmaet med flere sjak og projekter i gang samtidig.",
    basePricePerMonth: 899,
    pricePerActiveCarpenter: 129,
    highlighted: true,
    ctaLabel: "Vælg Værksted",
    featuresIntro: "Alt i Håndværker, plus:",
    features: [
      "Bonus og timemål pr. projekt",
      "Ekstraarbejde registreres for sig selv",
      "Hold og medarbejdere tilknyttes pr. projekt",
      "Dokumenter og noter samlet ét sted",
      "Beskeder mellem kontoret og folkene på pladsen",
    ],
  },
  {
    id: "entreprise",
    name: "Entreprise",
    seatRange: "15+ aktive tømrere",
    description: "Til den større virksomhed med mange samtidige projekter.",
    basePricePerMonth: 1799,
    pricePerActiveCarpenter: 109,
    highlighted: false,
    ctaLabel: "Vælg Entreprise",
    featuresIntro: "Alt i Værksted, plus:",
    features: [
      "Timer og historik på tværs af alle projekter",
      "Fuldt nedbrudt timeregnskab ned til hver opgave",
      "Prioriteret support med kortere svartid",
      "Personlig opstart med fast kontaktperson",
    ],
  },
];

const INCLUDED_IN_ALL_PLANS = [
  { icon: "support_agent", label: "Dansk support" },
  { icon: "lock_open", label: "Ingen binding" },
  { icon: "public", label: "Data driftet i EU" },
  { icon: "bolt", label: "Kom i gang på under en dag" },
];

const FAQ_ITEMS = [
  {
    question: "Hvad tæller som en aktiv tømrer?",
    answer:
      "En tømrer, I ikke har markeret som fratrådt. Stopper nogen, sætter I dem til fratrådt samme dag, og personen tæller ikke længere med i prisen.",
  },
  {
    question: "Kan vi skifte plan senere?",
    answer: "Ja. I kan skifte op eller ned, i takt med at holdets størrelse ændrer sig – det kræver ingen ny aftale.",
  },
  {
    question: "Er der binding eller opsigelsesgebyr?",
    answer: "Nej. Opsig med en måneds varsel, uanset hvilken plan I har valgt.",
  },
  {
    question: "Hvad hvis vi har brug for noget, der ikke står her?",
    answer:
      "Skriv til os, så finder vi en løsning – det gælder især større firmaer med særlige krav til integration eller opsætning.",
  },
];

function formatKr(amount: number) {
  return `${amount.toLocaleString("da-DK")} kr.`;
}

export default function PriserPage() {
  return (
    <div className="mx-auto max-w-6xl px-container-padding py-section-gap">
      <section className="max-w-2xl">
        <h1 className="font-serif text-display">Én pris pr. aktiv tømrer, hver måned.</h1>
        <p className="mt-4 max-w-xl text-body-lg text-on-surface-variant">
          Når en medarbejder stopper, stopper betalingen for den plads samme dag. Ingen binding, ingen
          opsigelsesgebyr.
        </p>
      </section>

      <section className="mt-section-gap grid grid-cols-1 gap-6 md:grid-cols-3">
        {PRICING_TIERS.map((tier) => {
          const muted = tier.highlighted ? "text-on-primary/80" : "text-on-surface-variant";
          const body = tier.highlighted ? "text-on-primary" : "text-on-surface";

          return (
            <div
              key={tier.id}
              className={
                tier.highlighted
                  ? "flex flex-col rounded-xl bg-tertiary px-6 py-8 text-on-tertiary shadow-lg md:-mt-6 md:py-10"
                  : "flex flex-col rounded-lg border border-outline-variant bg-surface-container-lowest px-6 py-8"
              }
            >
              {tier.highlighted && (
                <p className="mb-4 text-label-md text-on-tertiary/80">Anbefalet til de fleste tømrerfirmaer</p>
              )}

              <h3 className="font-serif text-title-lg">{tier.name}</h3>
              <p className={`mt-1 text-body-md ${muted}`}>{tier.seatRange}</p>
              <p className={`mt-3 text-body-md ${muted}`}>{tier.description}</p>

              <div className="mt-6">
                <p className="font-serif text-headline-lg">{formatKr(tier.pricePerActiveCarpenter)}/md.</p>
                <p className={`mt-1 text-body-md ${muted}`}>pr. aktiv tømrer</p>
                <p className={`mt-3 text-body-md ${muted}`}>+ {formatKr(tier.basePricePerMonth)}/md. i grundgebyr</p>
              </div>

              <Link
                href="/opret-konto"
                className={
                  tier.highlighted
                    ? "mt-6 inline-flex items-center justify-center rounded-lg bg-on-tertiary px-4 py-2 text-body-md font-medium text-tertiary transition hover:bg-on-tertiary-container"
                    : "mt-6 inline-flex items-center justify-center rounded-lg border border-outline-variant px-4 py-2 text-body-md font-medium text-on-background transition hover:bg-surface-container"
                }
              >
                {tier.ctaLabel}
              </Link>

              <div
                className={
                  tier.highlighted
                    ? "mt-8 border-t border-on-tertiary/20 pt-6"
                    : "mt-8 border-t border-outline-variant pt-6"
                }
              >
                {tier.featuresIntro && (
                  <p className={`mb-3 text-body-md font-medium ${muted}`}>{tier.featuresIntro}</p>
                )}
                <ul className="flex flex-col gap-3">
                  {tier.features.map((feature) => (
                    <li key={feature} className="flex items-start gap-2 text-body-md">
                      <span
                        className={`material-symbols-outlined mt-0.5 text-lg ${
                          tier.highlighted ? "text-on-tertiary" : "text-tertiary"
                        }`}
                      >
                        check
                      </span>
                      <span className={body}>{feature}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          );
        })}
      </section>

      <section className="mt-section-gap rounded-lg bg-surface-container-low px-6 py-6 md:px-8">
        <h2 className="font-serif text-title-lg">Inkluderet i alle planer</h2>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-4">
          {INCLUDED_IN_ALL_PLANS.map((item) => (
            <div key={item.label} className="flex items-center gap-2">
              <span className="material-symbols-outlined text-xl text-tertiary">{item.icon}</span>
              <span className="text-body-md text-on-surface-variant">{item.label}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="mt-section-gap max-w-2xl">
        <h2 className="font-serif text-headline-md">Ofte stillede spørgsmål</h2>
        <div className="mt-6 flex flex-col">
          {FAQ_ITEMS.map((item) => (
            <div key={item.question} className="border-t border-outline-variant py-6 first:border-t-0 first:pt-0">
              <h3 className="text-title-lg">{item.question}</h3>
              <p className="mt-2 text-body-md text-on-surface-variant">{item.answer}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mt-section-gap flex flex-col items-start gap-4 border-t border-outline-variant pt-section-gap">
        <h2 className="font-serif text-headline-md">Klar til at få styr på holdet?</h2>
        <p className="text-body-lg text-on-surface-variant">Opret jeres firma, og invitér tømrerne, når I er klar.</p>
        <div className="flex items-center gap-4">
          <Link
            href="/opret-konto"
            className="rounded-lg bg-tertiary px-5 py-2.5 text-body-md font-medium text-on-tertiary transition hover:bg-tertiary-container"
          >
            Prøv gratis
          </Link>
          <Link href="/login" className="text-body-md text-on-surface-variant transition hover:text-on-background">
            Har I allerede en konto? Log ind
          </Link>
        </div>
      </section>
    </div>
  );
}
