import { redirect } from "next/navigation";
import Link from "next/link";
import { auth } from "@/auth";

export default async function Home() {
  const session = await auth();
  if (session?.user) {
    redirect(session.user.role === "owner" ? "/dashboard" : "/hjem");
  }

  return (
    <>
      <section className="overflow-hidden border-b border-outline-variant/60 bg-background">
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-container-padding py-section-gap md:grid-cols-2 md:py-24">
          <div className="animate-nh-rise">
            <h1 className="font-serif text-headline-lg-mobile text-on-background md:text-display">
              Ugeplan, timer og projekter i ét system frem for tre regneark.
            </h1>
            <p className="mt-6 max-w-xl text-body-lg text-on-surface-variant">
              Nogh samler ugeplanlægning, timeregistrering og projektstyring for tømrerfirmaet. Se
              hvor mange timer der er brugt på et projekt, mens arbejdet stadig kører – ikke først
              når regnskabet gøres op.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-4">
              <Link
                href="/opret-konto"
                className="rounded-lg bg-tertiary px-6 py-3 text-body-lg font-medium text-on-tertiary transition hover:bg-tertiary-container focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tertiary"
              >
                Prøv gratis
              </Link>
              <Link
                href="/priser"
                className="rounded-lg border border-outline-variant px-6 py-3 text-body-lg font-medium text-on-background transition hover:bg-surface-container-low focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tertiary"
              >
                Se priser
              </Link>
            </div>
            <p className="mt-8 text-body-md text-on-surface-variant">
              Udviklet ud fra et værktøj, der bruges i produktionen hos et rigtigt dansk
              tømrerfirma hver dag – ikke et koncept på tegnebrættet.
            </p>
          </div>

          {/* Real product UI, not a stock illustration - stays in the app's own
              primary blue so it reads as a truthful preview of the actual tool. */}
          <div className="hidden animate-nh-rise sm:block" style={{ animationDelay: "150ms" }}>
            <div
              className="rounded-xl border border-outline-variant/60 bg-surface-container-lowest shadow-sm"
              aria-hidden="true"
            >
              <div className="flex items-center justify-between rounded-t-xl bg-primary px-5 py-3 text-on-primary">
                <span className="text-title-lg">Uge 7</span>
                <span className="material-symbols-outlined text-[20px]">calendar_view_week</span>
              </div>
              <div className="grid grid-cols-5 gap-2 p-5 sm:gap-3">
                <div className="flex flex-col gap-2">
                  <span className="text-center text-label-md text-on-surface-variant">Man</span>
                  <div className="flex h-14 items-center rounded-lg bg-primary px-2 text-label-md text-on-primary">
                    <span className="truncate">Nybyg</span>
                  </div>
                </div>
                <div className="flex flex-col gap-2">
                  <span className="text-center text-label-md text-on-surface-variant">Tir</span>
                  <div className="flex h-10 items-center rounded-lg bg-tertiary px-2 text-label-md text-on-tertiary">
                    <span className="truncate">Renovering</span>
                  </div>
                  <div className="flex h-8 items-center rounded-lg bg-surface-container-high px-2 text-label-md text-on-surface-variant">
                    <span className="truncate">Tag</span>
                  </div>
                </div>
                <div className="flex flex-col gap-2">
                  <span className="text-center text-label-md text-on-surface-variant">Ons</span>
                  <div className="relative z-10 flex h-14 rotate-2 items-center rounded-lg bg-secondary px-2 text-label-md text-on-secondary shadow-lg ring-2 ring-secondary/30">
                    <span className="truncate pr-4">Tilbygning</span>
                    <span className="material-symbols-outlined absolute right-1 top-1 text-[12px] opacity-70">
                      drag_indicator
                    </span>
                  </div>
                </div>
                <div className="flex flex-col gap-2">
                  <span className="text-center text-label-md text-on-surface-variant">Tor</span>
                  <div className="flex h-20 items-center rounded-lg bg-primary-container px-2 text-label-md text-on-primary">
                    <span className="truncate">Nybyg</span>
                  </div>
                </div>
                <div className="flex flex-col gap-2">
                  <span className="text-center text-label-md text-on-surface-variant">Fre</span>
                  <div className="flex h-10 items-center rounded-lg bg-tertiary-container px-2 text-label-md text-on-tertiary-container">
                    <span className="truncate">Renovering</span>
                  </div>
                  <div className="flex h-8 items-center rounded-lg bg-surface-container-high px-2 text-label-md text-on-surface-variant">
                    <span className="truncate">Opmåling</span>
                  </div>
                </div>
              </div>
            </div>
            <p className="mt-4 text-body-md text-on-surface-variant">
              Ugeplanen for hele holdet. Træk en vagt til en anden dag, når planerne ændrer sig.
            </p>
          </div>
        </div>
      </section>

      {/* Asymmetric label + headline + copy blocks, proof drawn from real UI -
          no icon-in-a-box feature grid. */}
      <section className="bg-background">
        <div className="mx-auto max-w-6xl px-container-padding py-section-gap md:py-24">
          <div className="grid gap-10 border-t border-outline-variant/60 pt-section-gap md:grid-cols-5 md:gap-16">
            <div className="md:col-span-2">
              <p className="font-mono text-label-md uppercase tracking-wide text-tertiary">Ugeplan</p>
              <h2 className="mt-3 font-serif text-headline-md text-on-background md:text-headline-lg">
                Flyt en vagt med et træk
              </h2>
            </div>
            <div className="md:col-span-3">
              <p className="text-body-lg text-on-surface-variant">
                Planlæg ugen for hele holdet, og flyt en vagt til en anden dag eller medarbejder
                direkte i kalenderen, når planerne ændrer sig – ingen separat Excel-ark der skal
                opdateres bagefter.
              </p>
              <p className="mt-4 text-body-lg text-on-surface-variant">
                Hver medarbejder registrerer selv sine timer dagligt, og du godkender dem, før de
                går videre til afregning eller løn.
              </p>
            </div>
          </div>

          <div className="mt-section-gap grid gap-10 border-t border-outline-variant/60 pt-section-gap md:grid-cols-5 md:items-center md:gap-16">
            <div className="order-2 md:order-1 md:col-span-3">
              <div className="rounded-lg bg-surface-container-low p-5">
                <div className="flex items-baseline justify-between text-body-md text-on-surface-variant">
                  <span>Timemål</span>
                  <span className="font-mono text-title-lg text-on-background">32 / 40 timer</span>
                </div>
                <div className="mt-3 h-3 w-full overflow-hidden rounded-full bg-surface-container-high">
                  <div className="h-full w-4/5 rounded-full bg-tertiary" />
                </div>
                <p className="mt-3 text-body-md text-on-surface-variant">
                  8 timer tilbage til bonus, hvis projektet afleveres som planlagt.
                </p>
              </div>
            </div>
            <div className="order-1 md:order-2 md:col-span-2">
              <p className="font-mono text-label-md uppercase tracking-wide text-tertiary">Timemål og bonus</p>
              <h2 className="mt-3 font-serif text-headline-md text-on-background md:text-headline-lg">
                Se om timerne holder, mens projektet kører
              </h2>
              <p className="mt-4 text-body-lg text-on-surface-variant">
                Sæt et timemål for projektet, og følg forbruget, efterhånden som holdet logger
                timer. Ligger I under målet, regner Nogh automatisk bonuspotentialet ud – med det
                samme, ikke først ved aflevering.
              </p>
            </div>
          </div>

          <div className="mt-section-gap grid gap-10 border-t border-outline-variant/60 pt-section-gap md:grid-cols-5 md:gap-16">
            <div className="md:col-span-2">
              <p className="font-mono text-label-md uppercase tracking-wide text-tertiary">Projekter i dybden</p>
              <h2 className="mt-3 font-serif text-headline-md text-on-background md:text-headline-lg">
                Fra hele projektet ned til den enkelte blok
              </h2>
            </div>
            <div className="md:col-span-3">
              <p className="text-body-lg text-on-surface-variant">
                Del et projekt op i etaper og blokke, så timer, opgaver og materialer kan følges
                helt ned i detaljen, ikke kun på projektniveau.
              </p>
              <p className="mt-4 text-body-lg text-on-surface-variant">
                Tag billeder direkte på projektet til kvalitetssikring, og registrér tillægsarbejde
                for sig selv, så snart det opstår – adskilt fra den oprindelige aftale, så intet
                bliver glemt ved afregning.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="border-t border-outline-variant/60 bg-surface-container-low">
        <div className="mx-auto max-w-6xl px-container-padding py-section-gap text-center md:py-24">
          <h2 className="font-serif text-headline-lg-mobile text-on-background md:text-headline-lg">
            Klar til at lægge regnearkene på hylden?
          </h2>
          <p className="mx-auto mt-4 max-w-2xl text-body-lg text-on-surface-variant">
            Opret jeres firma i Nogh, og få ugeplan, timer og projekter samlet samme sted fra dag
            ét.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-4">
            <Link
              href="/opret-konto"
              className="rounded-lg bg-tertiary px-6 py-3 text-body-lg font-medium text-on-tertiary transition hover:bg-tertiary-container focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tertiary"
            >
              Prøv gratis
            </Link>
            <Link
              href="/priser"
              className="rounded-lg border border-outline-variant px-6 py-3 text-body-lg font-medium text-on-background transition hover:bg-surface-container focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tertiary"
            >
              Se priser
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
