import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { BonusDemo } from "@/components/marketing/bonus-demo";
import { SignupButtons } from "@/components/marketing/brand";
import { ClosingCta } from "@/components/marketing/closing-cta";
import { FaqList } from "@/components/marketing/faq-list";
import { HeroPlanner } from "@/components/marketing/hero-planner";
import { ProductTabs } from "@/components/marketing/product-tabs";
import { ProjectHouses } from "@/components/marketing/project-houses";
import { RoofTruss } from "@/components/marketing/roof-truss";
import { WallDemo } from "@/components/marketing/wall-demo";

const FACTS = [
  { title: "Ingen binding", text: "Opsig med en måneds varsel. Der er intet gebyr." },
  { title: "Data i EU", text: "Jeres timer, billeder og kundedata driftes i EU." },
  { title: "Dansk hele vejen", text: "Systemet og supporten er på dansk." },
  { title: "Pris efter holdet", text: "I betaler for de tømrere, der er aktive." },
];

const STEPS = [
  { title: "Opret firmaet", text: "Udfyld firmaets oplysninger, og invitér tømrerne, når I er klar." },
  { title: "Læg projekterne ind", text: "Del dem op i etaper og blokke, hvis det giver mening, og sæt et timemål." },
  { title: "Planlæg ugen", text: "Fordel vagterne på holdet. Hver tømrer kan se sin egen kalender." },
  { title: "Godkend timerne", text: "Tømrerne registrerer dagens arbejde. Du godkender og følger projektet undervejs." },
];

const FAQ_ITEMS = [
  {
    question: "Skal tømrerne installere noget?",
    answer: "Nej. Simpledesk åbner i browseren, både på kontorets computer og på telefonen ude på pladsen.",
  },
  {
    question: "Kan tømrerne se det samme som kontoret?",
    answer: "Nej. En tømrer ser sin egen kalender, sine egne timer og de projekter, vedkommende er tilknyttet. Overblikket over hele firmaet ligger hos ejeren.",
  },
  {
    question: "Hvad sker der med timerne, når de er registreret?",
    answer: "De lægges på projektet med det samme, så forbruget passer. Du gennemgår og godkender dem, før de bruges til løn og fakturering.",
  },
  {
    question: "Hvordan holder vi styr på ekstraarbejde?",
    answer: "I opretter det som en selvstændig sag på projektet med egne timer. Det tæller ikke med i det oprindelige timemål, og det står klart, når der skal afregnes.",
  },
  {
    question: "Passer Simpledesk til andre håndværksfag?",
    answer: "Simpledesk er lavet til tømrerfirmaer. Etaper, blokke, ekstraarbejde og fotodokumentation følger den måde, et tømrerhold arbejder på.",
  },
];

const container = "mx-auto max-w-[1240px] px-5 md:px-8";

export default async function Home() {
  const session = await auth();
  if (session?.user) {
    redirect(session.user.role === "owner" ? "/dashboard" : "/hjem");
  }

  return (
    <>
      <section className="overflow-hidden">
        <div className={`${container} pt-12 text-center md:pt-16`}>
          <h1 className="mx-auto max-w-[19ch] text-balance font-serif text-mk-hero">
            Få styr på ugen, timerne og byggesagerne
          </h1>
          <p className="mx-auto mt-6 max-w-[56ch] text-mk-lead text-mk-body">
            Simpledesk samler ugeplan, timeregistrering og projekter for tømrerfirmaet, så kontoret og pladsen
            arbejder ud fra det samme.
          </p>
          <SignupButtons className="mt-9 justify-center" />
        </div>
        {/* The week plan is the house; the truss is its roof. */}
        <div className="relative mt-10 pb-16 md:mt-6 md:pb-24">
          <div className="absolute inset-x-0 bottom-0 h-[52%] bg-mk-pine-light" aria-hidden="true" />
          <div className="relative mx-auto max-w-[1200px] px-1 md:px-6">
            <RoofTruss className="relative z-10 block w-full" />
            <div className="mx-[5.6%] -mt-[2%]">
              <HeroPlanner />
            </div>
          </div>
        </div>
      </section>

      <section id="om" className={`${container} scroll-mt-16 py-24 md:py-32`}>
        <div className="grid gap-8 lg:grid-cols-2 lg:gap-16">
          <h2 className="max-w-[14ch] text-balance font-serif text-mk-h2">Bygget på en rigtig arbejdsdag</h2>
          <div className="max-w-[58ch] text-mk-lead text-mk-body">
            <p>
              Simpledesk er udviklet ud fra et værktøj, som et dansk tømrerfirma bruger i driften hver dag. Det er
              derfor, der findes etaper og blokke, og det er derfor, ekstraarbejde har sin egen plads.
            </p>
            <p className="mt-5">
              I stedet for ét regneark til ugen, ét til timerne og ét til projekterne har I ét sted, hvor det
              hele hænger sammen.
            </p>
          </div>
        </div>
        <dl className="mt-16 grid gap-x-8 gap-y-8 border-t border-mk-line pt-10 sm:grid-cols-2 lg:grid-cols-4">
          {FACTS.map((fact) => (
            <div key={fact.title}>
              <dt className="text-[19px] font-semibold">{fact.title}</dt>
              <dd className="mt-1.5 max-w-[30ch] text-[16px] leading-6 text-mk-body">{fact.text}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section id="produkt" className={`${container} scroll-mt-16 pb-24 md:pb-32`}>
        <h2 className="mx-auto mb-10 max-w-[20ch] text-balance text-center font-serif text-mk-h2 md:mb-12">
          Fra første opkald til godkendte timer
        </h2>
        <ProductTabs />
      </section>

      <section id="etaper" className="scroll-mt-16 border-t border-mk-line">
        <div className={`${container} py-24 md:py-32`}>
          <div className="mb-14 grid gap-6 lg:grid-cols-2 lg:gap-16">
            <h2 className="max-w-[16ch] text-balance font-serif text-mk-h2">Følg hele byggeriet eller en enkelt blok</h2>
            <p className="max-w-[56ch] text-mk-lead text-mk-body">
              Del et projekt op i etaper og blokke. Timerne registreres, hvor arbejdet sker, og lægges sammen
              hele vejen op. Vælg en del af byggeriet, og se forbruget.
            </p>
          </div>
          <ProjectHouses />
        </div>
      </section>

      <section id="bonus" className="scroll-mt-16 bg-mk-rust text-white">
        <div className={`${container} grid items-center gap-12 py-24 md:py-32 lg:grid-cols-[1fr_1.1fr] lg:gap-20`}>
          <div>
            <h2 className="max-w-[14ch] text-balance font-serif text-mk-h2">Se bonussen, mens der stadig er noget at gøre ved den</h2>
            <p className="mt-6 max-w-[48ch] text-mk-lead text-white/90">
              Sæt et timemål på projektet. Hver gang holdet registrerer timer, regner Simpledesk ud, hvor mange der
              er tilbage, og hvad de er værd i bonus.
            </p>
            <p className="mt-5 max-w-[48ch] text-mk-lead text-white/90">
              Tømrerne kan se det samme tal som kontoret.
            </p>
          </div>
          <BonusDemo />
        </div>
      </section>

      <section id="kvalitetssikring" className={`${container} grid scroll-mt-16 items-center gap-12 py-24 md:py-32 lg:grid-cols-[1.35fr_1fr] lg:gap-20`}>
        <div className="lg:order-last">
          <h2 className="max-w-[13ch] text-balance font-serif text-mk-h2">Væggen lukkes. Billedet bliver.</h2>
          <p className="mt-6 text-mk-lead text-mk-body">
            Tag et billede af isolering, rør og kabler, før gipsen kommer op, og læg det på projektet eller
            den enkelte opgave.
          </p>
          <p className="mt-5 text-mk-lead text-mk-body">
            Spørger kunden et år senere, hvor vandrøret går, ligger billedet der stadig.
          </p>
        </div>
        <WallDemo />
      </section>

      <section id="kom-i-gang" className="scroll-mt-16 bg-mk-pine-light">
        <div className={`${container} py-24 md:py-32`}>
          <h2 className="max-w-[16ch] text-balance font-serif text-mk-h2">I gang på under en dag</h2>
          <ol className="mt-14 grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((step, index) => (
              <li key={step.title} className="border-t-[6px] border-mk-rust pt-6">
                <span className="font-serif text-[44px] font-[380] leading-none text-mk-rust" aria-hidden="true">{index + 1}</span>
                <h3 className="mt-5 text-[20px] font-semibold">{step.title}</h3>
                <p className="mt-2 max-w-[32ch] text-mk-copy text-mk-body">{step.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section id="spoergsmaal" className={`${container} grid scroll-mt-16 gap-10 py-24 md:py-32 lg:grid-cols-[1fr_1.7fr] lg:gap-16`}>
        <h2 className="max-w-[12ch] text-balance font-serif text-mk-h2">Spørgsmål om Simpledesk</h2>
        <FaqList items={FAQ_ITEMS} />
      </section>

      <ClosingCta
        title="Læg regnearkene på hylden"
        text="Opret jeres firma, og få ugeplan, timer og projekter samlet fra dag ét."
      />
    </>
  );
}
