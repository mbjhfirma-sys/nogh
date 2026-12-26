import type { Metadata } from "next";
import Link from "next/link";
import { clsx } from "clsx";
import { CheckIcon, buttonClasses } from "@/components/marketing/brand";
import { ClosingCta } from "@/components/marketing/closing-cta";
import { FaqList } from "@/components/marketing/faq-list";
import { PriceCalculator } from "@/components/marketing/price-calculator";
import { PRICING_TIERS, formatKr } from "@/components/marketing/pricing";

export const metadata: Metadata = {
  title: "Priser",
  description:
    "Priser for Simpledesk – projekt- og arbejdsstyring til tømrervirksomheder. Betal pr. aktiv tømrer, uden binding.",
};

const INCLUDED_IN_ALL_PLANS = ["Dansk support", "Ingen binding", "Data driftet i EU", "Kom i gang på under en dag"];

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
      "Skriv til os, så finder vi en løsning – det gælder især større firmaer med særlige krav til opsætningen.",
  },
];

export default function PriserPage() {
  return (
    <>
      <section className="mx-auto max-w-[1240px] px-5 pb-14 pt-16 text-center md:px-8 md:pb-16 md:pt-24">
        <h1 className="mx-auto max-w-[17ch] text-balance font-serif text-mk-hero">Betal for de tømrere, I&nbsp;har på holdet</h1>
        <p className="mx-auto mt-6 max-w-[52ch] text-mk-lead text-mk-body">
          Et fast grundgebyr og en pris pr. aktiv tømrer. Stopper en medarbejder, stopper betalingen for den
          plads samme dag.
        </p>
      </section>

      <section id="beregner" className="mx-auto max-w-[1240px] scroll-mt-24 px-5 md:px-8">
        <PriceCalculator />
      </section>

      <section id="planer" className="mx-auto max-w-[1240px] scroll-mt-20 px-5 pt-24 md:px-8 md:pt-32">
        <h2 className="font-serif text-mk-h2">Sammenlign planer</h2>
        <div className="mt-10 grid gap-5 lg:grid-cols-3">
          {PRICING_TIERS.map((tier) => {
            const dark = tier.highlighted;
            const muted = dark ? "text-white/75" : "text-mk-body";
            return (
              <div key={tier.id} className={clsx("flex flex-col rounded-2xl p-7 sm:p-9", dark ? "bg-mk-tar text-white" : "border border-mk-line")}>
                <h3 className="font-serif text-mk-h3">{tier.name}</h3>
                <p className={clsx("mt-1 text-[16px] font-medium", dark ? "text-mk-pine" : "text-mk-rust")}>{tier.seatRange}</p>
                <p className={clsx("mt-4 text-[16px] leading-6 lg:min-h-[48px]", muted)}>{tier.description}</p>

                <p className="mt-7 font-serif text-[48px] font-[380] leading-none tracking-[-0.02em]">
                  {formatKr(tier.pricePerActiveCarpenter)}
                </p>
                <p className={clsx("mt-3 text-[16px] leading-6", muted)}>
                  pr. aktiv tømrer om måneden, plus {formatKr(tier.basePricePerMonth)} i grundgebyr
                </p>

                <Link href="/opret-konto" className={clsx("mt-7 w-full", buttonClasses(dark ? "primary" : "outline"))}>
                  {tier.ctaLabel}
                </Link>

                <div className={clsx("mt-8 border-t pt-7", dark ? "border-white/20" : "border-mk-line")}>
                  {tier.featuresIntro && <p className="mb-4 text-[16px] font-semibold">{tier.featuresIntro}</p>}
                  <ul className="flex flex-col gap-3.5">
                    {tier.features.map((feature) => (
                      <li key={feature} className="flex items-start gap-3 text-[16px] leading-6">
                        <CheckIcon className={clsx("mt-0.5 h-5 w-5 shrink-0", dark ? "text-mk-pine" : "text-mk-rust")} />
                        {feature}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-5 flex flex-col gap-x-10 gap-y-4 rounded-2xl bg-mk-pine-light px-7 py-7 sm:px-9 lg:flex-row lg:items-center">
          <h2 className="text-[17px] font-semibold">Med i alle planer</h2>
          <ul className="flex flex-1 flex-wrap gap-x-8 gap-y-3 lg:justify-between">
            {INCLUDED_IN_ALL_PLANS.map((label) => (
              <li key={label} className="flex items-center gap-2.5 text-[16px]">
                <CheckIcon className="h-5 w-5 text-mk-rust" />
                {label}
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section id="spoergsmaal" className="mx-auto grid max-w-[1240px] scroll-mt-16 gap-10 px-5 py-24 md:px-8 md:py-32 lg:grid-cols-[1fr_1.7fr] lg:gap-16">
        <h2 className="max-w-[12ch] text-balance font-serif text-mk-h2">Spørgsmål om priser</h2>
        <FaqList items={FAQ_ITEMS} />
      </section>

      <ClosingCta title="Klar til at få styr på holdet?" text="Opret jeres firma, og invitér tømrerne, når I er klar." />
    </>
  );
}
