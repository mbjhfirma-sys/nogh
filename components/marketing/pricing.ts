export type PricingTier = {
  id: string;
  name: string;
  seatRange: string;
  description: string;
  /** Largest crew the plan is meant for; null means no upper limit. */
  maxCarpenters: number | null;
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
export const PRICING_TIERS: PricingTier[] = [
  {
    id: "handvaerker",
    name: "Håndværker",
    seatRange: "1–4 aktive tømrere",
    description: "Til enkeltmandsfirmaet og det lille sjak.",
    maxCarpenters: 4,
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
    maxCarpenters: 15,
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
    maxCarpenters: null,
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

export function formatKr(amount: number) {
  return `${amount.toLocaleString("da-DK")} kr.`;
}
