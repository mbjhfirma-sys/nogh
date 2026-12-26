"use client";

import { useEffect, useRef, useState } from "react";
import { clsx } from "clsx";
import { AreaIcon, PRODUCT_AREAS, type AreaId } from "./product-areas";
import { CheckIcon } from "./brand";

const COPY: Record<AreaId, { title: string; text: string; points: string[] }> = {
  planlaegning: {
    title: "Når planen ændrer sig, ændrer du den ét sted",
    text: "Læg ugen for hele holdet, og flyt en vagt med et træk, når vejret eller kunden vil noget andet. Den enkelte tømrer ser sin egen uge.",
    points: ["Vagter pr. tømrer, dag og projekt", "Flyt mellem dage og medarbejdere", "Hver tømrer har sin egen kalender"],
  },
  timer: {
    title: "Timerne er på plads, før lønnen skal køres",
    text: "Tømrerne registrerer selv deres timer dag for dag på det rigtige projekt. Du gennemgår og godkender dem, inden de bruges til løn og fakturering.",
    points: ["Daglig registrering fra pladsen", "Godkendelse, før timerne bruges", "Timerne lander på projektet med det samme"],
  },
  projekter: {
    title: "Ekstraarbejdet bliver husket, når regningen skrives",
    text: "Opgaver, materialer og dokumenter ligger på projektet. Kommer der arbejde til undervejs, får det sin egen sag med egne timer, adskilt fra den oprindelige aftale.",
    points: ["Ekstraarbejde som selvstændige sager", "Opgaver og materialer pr. projekt", "Dokumenter og noter samlet ét sted"],
  },
  kunder: {
    title: "Ingen henvendelse ligger og bliver glemt",
    text: "Skriv henvendelsen ind, når telefonen ringer, og sæt en dato for opfølgning. Bliver den til en opgave, kobler du projektet til kunden og adressen.",
    points: ["Kontakter, adresser og noter pr. kunde", "Opslag på CVR-nummer", "Status og opfølgningsdato på henvendelser"],
  },
};

const card = "rounded-xl border border-surface-variant bg-white";

function Badge({ tone, children }: { tone: "blue" | "green" | "grey"; children: React.ReactNode }) {
  return (
    <span className={clsx("shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-[12px] font-semibold", {
      "bg-primary-fixed text-primary": tone === "blue",
      "bg-[#d8f0dc] text-[#14532d]": tone === "green",
      "bg-surface-container-high text-on-surface-variant": tone === "grey",
    })}>
      {children}
    </span>
  );
}

function PlanMock() {
  const week = [
    { day: "Mandag", project: "Engvej", time: "07:00–15:00", color: "#003594" },
    { day: "Tirsdag", project: "Engvej", time: "07:00–15:00", color: "#003594" },
    { day: "Onsdag", project: null, time: "Ingen vagter", color: "" },
    { day: "Torsdag", project: "Skovvej", time: "07:00–15:00", color: "#F6A309" },
    { day: "Fredag", project: "Service", time: "08:00–12:00", color: "#943700" },
  ];
  return (
    <div className="mx-auto w-full max-w-[300px] rounded-[34px] bg-mk-ink p-2.5 shadow-[0_30px_50px_-25px_rgb(34_24_19/0.6)]">
      <div className="rounded-[25px] bg-background px-4 pb-6 pt-5">
        <p className="text-[19px] font-bold">Min kalender</p>
        <p className="text-[13px] text-on-surface-variant">Emil, 28 timer planlagt</p>
        <ul className="mt-4 flex flex-col gap-2">
          {week.map((item) => (
            <li key={item.day} className={clsx("rounded-[10px] border px-3 py-2", item.project ? "border-l-4 border-surface-variant bg-white" : "border-dashed border-outline-variant")} style={item.project ? { borderLeftColor: item.color } : undefined}>
              <p className="text-[12px] text-on-surface-variant">{item.day}</p>
              <p className="flex justify-between gap-2 text-[14px] font-semibold">
                {item.project ?? <span className="font-normal text-on-surface-variant">{item.time}</span>}
                {item.project && <span className="font-normal tabular-nums text-on-surface-variant">{item.time}</span>}
              </p>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function HoursMock() {
  const rows = [
    { name: "Emil", project: "Engvej", hours: "8,0 t" },
    { name: "Sofie", project: "Engvej", hours: "7,5 t" },
    { name: "Rune", project: "Skovvej", hours: "8,0 t" },
    { name: "Freja", project: "Havnen", hours: "8,0 t" },
  ];
  const [approved, setApproved] = useState<string[]>(["Emil"]);
  return (
    <div className={clsx(card, "p-4 sm:p-6")}>
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-[17px] font-bold">Timer, mandag</p>
        <p className="text-[13px] tabular-nums text-on-surface-variant">{approved.length} af {rows.length} godkendt</p>
      </div>
      <ul className="mt-3">
        {rows.map((row) => {
          const done = approved.includes(row.name);
          return (
            <li key={row.name} className="flex min-h-[64px] items-center gap-3 border-t border-surface-variant">
              <div className="min-w-0 flex-1">
                <p className="text-[15px] font-semibold">{row.name}</p>
                <p className="text-[13px] text-on-surface-variant">{row.project}</p>
              </div>
              <p className="text-[15px] font-semibold tabular-nums">{row.hours}</p>
              <div className="flex w-[104px] justify-end">
                {done ? (
                  <Badge tone="green">Godkendt</Badge>
                ) : (
                  <button type="button" onClick={() => setApproved((prev) => [...prev, row.name])} className="rounded-lg bg-primary px-3.5 py-2 text-[13px] font-semibold text-white hover:bg-primary-container focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
                    Godkend
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function ProjectMock() {
  const cases = [
    { title: "Ekstra hylder i entréen", hours: "3,5 t", done: true },
    { title: "Udskiftning af rådden rem", hours: "11,0 t", done: false },
    { title: "Ny lem til loftet", hours: "4,0 t", done: false },
  ];
  return (
    <div className={clsx(card, "p-4 sm:p-6")}>
      <p className="text-[17px] font-bold">Skovvej</p>
      <div className="mt-4 grid grid-cols-2 gap-3">
        <div className="rounded-lg bg-surface-container-low p-3.5">
          <p className="text-[13px] text-on-surface-variant">Aftalt arbejde</p>
          <p className="text-[24px] font-bold tabular-nums">142,0 t</p>
        </div>
        <div className="rounded-lg bg-primary-fixed p-3.5 text-primary">
          <p className="text-[13px]">Ekstraarbejde</p>
          <p className="text-[24px] font-bold tabular-nums">18,5 t</p>
        </div>
      </div>
      <p className="mt-5 text-[14px] font-semibold">Ekstraarbejde</p>
      <ul className="mt-1">
        {cases.map((item) => (
          <li key={item.title} className="flex min-h-[54px] items-center gap-3 border-t border-surface-variant text-[14px]">
            <span className="min-w-0 flex-1 truncate">{item.title}</span>
            <span className="font-semibold tabular-nums">{item.hours}</span>
            <Badge tone={item.done ? "green" : "blue"}>{item.done ? "Afsluttet" : "Åben"}</Badge>
          </li>
        ))}
      </ul>
    </div>
  );
}

function CustomerMock() {
  const rows = [
    { subject: "Nyt tag på sommerhus", name: "Karen", note: "Opfølgning: i morgen", status: "Ny", tone: "blue" },
    { subject: "Tilbygning, 24 m²", name: "Boligforening", note: "Opfølgning: torsdag", status: "Kontaktet", tone: "grey" },
    { subject: "Terrasse mod syd", name: "Ole", note: "Koblet til projekt", status: "Konverteret", tone: "green" },
  ] as const;
  return (
    <div className={clsx(card, "p-4 sm:p-6")}>
      <p className="text-[17px] font-bold">Henvendelser</p>
      <ul className="mt-3">
        {rows.map((row) => (
          <li key={row.subject} className="flex min-h-[84px] items-center gap-3 border-t border-surface-variant">
            <div className="min-w-0 flex-1">
              <p className="truncate text-[15px] font-semibold">{row.subject}</p>
              <p className="text-[13px] text-on-surface-variant">{row.name}</p>
              <p className="text-[13px] text-on-surface-variant">{row.note}</p>
            </div>
            <Badge tone={row.tone}>{row.status}</Badge>
          </li>
        ))}
      </ul>
    </div>
  );
}

const MOCKS: Record<AreaId, () => React.ReactNode> = {
  planlaegning: PlanMock,
  timer: HoursMock,
  projekter: ProjectMock,
  kunder: CustomerMock,
};

export function ProductTabs() {
  const [active, setActive] = useState<AreaId>("planlaegning");
  const tabs = useRef<Partial<Record<AreaId, HTMLButtonElement | null>>>({});

  // Nav and footer link to /#timer etc.; the ids live on the tab buttons.
  useEffect(() => {
    function syncFromHash() {
      const area = PRODUCT_AREAS.find((a) => `#${a.id}` === window.location.hash);
      if (area) setActive(area.id);
    }
    syncFromHash();
    window.addEventListener("hashchange", syncFromHash);
    return () => window.removeEventListener("hashchange", syncFromHash);
  }, []);

  function onKeyDown(event: React.KeyboardEvent) {
    const index = PRODUCT_AREAS.findIndex((a) => a.id === active);
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = PRODUCT_AREAS[(index + step + PRODUCT_AREAS.length) % PRODUCT_AREAS.length].id;
    setActive(next);
    tabs.current[next]?.focus();
  }

  return (
    <div>
      <div role="tablist" aria-label="Produktområder" onKeyDown={onKeyDown} className="grid grid-cols-2 border-b border-mk-line sm:grid-cols-4">
        {PRODUCT_AREAS.map((area) => (
          <button
            key={area.id}
            id={area.id}
            ref={(el) => { tabs.current[area.id] = el; }}
            type="button"
            role="tab"
            aria-selected={active === area.id}
            aria-controls={`panel-${area.id}`}
            tabIndex={active === area.id ? 0 : -1}
            onClick={() => setActive(area.id)}
            className={clsx(
              "-mb-px flex scroll-mt-28 items-center justify-center gap-2.5 border-b-[3px] px-2 py-4 text-[17px] font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-mk-rust",
              active === area.id ? "border-mk-rust text-mk-ink" : "border-transparent text-mk-body hover:text-mk-rust"
            )}
          >
            <AreaIcon id={area.id} className={clsx("h-5 w-5", active === area.id && "text-mk-rust")} />
            {area.label}
          </button>
        ))}
      </div>

      {PRODUCT_AREAS.map((area) => {
        const copy = COPY[area.id];
        const Mock = MOCKS[area.id];
        return (
          <div
            key={area.id}
            id={`panel-${area.id}`}
            role="tabpanel"
            aria-labelledby={area.id}
            hidden={active !== area.id}
            className="mt-8"
          >
            <div className="mk-fade grid overflow-hidden rounded-2xl border border-mk-line lg:grid-cols-[1fr_1.1fr]" style={{ animationDuration: "250ms" }}>
              <div className="flex flex-col justify-center bg-white p-7 sm:p-10 lg:p-14">
                <h3 className="text-balance font-serif text-mk-h3">{copy.title}</h3>
                <p className="mt-4 text-mk-copy text-mk-body">{copy.text}</p>
                <ul className="mt-7 flex flex-col gap-3.5 border-t border-mk-line pt-7">
                  {copy.points.map((point) => (
                    <li key={point} className="flex items-start gap-3 text-[16px] font-medium">
                      <CheckIcon className="mt-0.5 h-5 w-5 shrink-0 text-mk-rust" />
                      {point}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="flex items-center bg-mk-pine px-4 py-10 font-sans text-on-surface sm:px-10 lg:min-h-[540px]">
                <div className="w-full"><Mock /></div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
