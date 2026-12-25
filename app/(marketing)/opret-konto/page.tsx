"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent, InputHTMLAttributes } from "react";
import Link from "next/link";
import { clsx } from "clsx";

/**
 * TODO(backend): purely presentational for now - local state only, no
 * server action, no fetch, no persistence. Wire this up to real
 * account/organization creation once that backend work lands.
 */

type Step = "company" | "owner" | "success";

interface CompanyData {
  companyName: string;
  cvr: string;
  address: string;
  postalCode: string;
  city: string;
}

interface OwnerData {
  name: string;
  email: string;
  password: string;
  confirmPassword: string;
  acceptedTerms: boolean;
}

type CompanyErrors = Partial<Record<keyof CompanyData, string>>;
type OwnerErrors = Partial<Record<keyof OwnerData, string>>;

const initialCompany: CompanyData = {
  companyName: "",
  cvr: "",
  address: "",
  postalCode: "",
  city: "",
};

const initialOwner: OwnerData = {
  name: "",
  email: "",
  password: "",
  confirmPassword: "",
  acceptedTerms: false,
};

const capabilities = [
  "Ugeplan med træk-og-slip af vagter",
  "Projekter delt i etaper og blokke",
  "Timer registreret pr. dag, godkendt af dig",
  "Fotodokumentation til kvalitetssikring",
];

function validateCompany(data: CompanyData): CompanyErrors {
  const errors: CompanyErrors = {};
  if (!data.companyName.trim()) {
    errors.companyName = "Udfyld firmanavnet.";
  }
  if (data.cvr.trim() && !/^\d{8}$/.test(data.cvr.trim())) {
    errors.cvr = "CVR-nummeret skal bestå af 8 cifre.";
  }
  if (data.postalCode.trim() && !/^\d{4}$/.test(data.postalCode.trim())) {
    errors.postalCode = "Postnummeret skal bestå af 4 cifre.";
  }
  return errors;
}

function validateOwner(data: OwnerData): OwnerErrors {
  const errors: OwnerErrors = {};
  if (!data.name.trim()) {
    errors.name = "Udfyld dit navn.";
  }
  if (!data.email.trim()) {
    errors.email = "Udfyld din emailadresse.";
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email.trim())) {
    errors.email = "Indtast en gyldig emailadresse.";
  }
  if (!data.password) {
    errors.password = "Vælg en adgangskode.";
  } else if (data.password.length < 8) {
    errors.password = "Adgangskoden skal være mindst 8 tegn.";
  }
  if (data.confirmPassword !== data.password) {
    errors.confirmPassword = "Adgangskoderne er ikke ens.";
  }
  if (!data.acceptedTerms) {
    errors.acceptedTerms = "Du skal acceptere vilkårene for at fortsætte.";
  }
  return errors;
}

const inputBaseClasses =
  "w-full rounded-lg border bg-surface-container-lowest px-3.5 py-2.5 text-body-lg text-on-background placeholder:text-on-surface-variant/60 transition focus:outline-none focus:ring-2 focus:ring-tertiary/30";

function fieldBorderClasses(hasError: boolean) {
  return hasError ? "border-error focus:border-error" : "border-outline-variant focus:border-tertiary";
}

const primaryButtonClasses =
  "rounded-lg bg-tertiary text-body-lg font-medium text-on-tertiary transition hover:bg-tertiary-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tertiary/40 focus-visible:ring-offset-2";

const secondaryButtonClasses =
  "rounded-lg border border-outline-variant text-body-lg font-medium text-on-surface-variant transition hover:bg-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tertiary/40 focus-visible:ring-offset-2";

interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  id: string;
  label: string;
  error?: string;
  hint?: string;
}

function Field({ id, label, error, hint, className, ...inputProps }: FieldProps) {
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-body-md font-medium text-on-background">
        {label}
      </label>
      <input
        id={id}
        aria-invalid={Boolean(error)}
        aria-describedby={describedBy}
        className={clsx(inputBaseClasses, fieldBorderClasses(Boolean(error)), className)}
        {...inputProps}
      />
      {error ? (
        <p id={`${id}-error`} className="mt-1.5 text-label-md text-error">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="mt-1.5 text-label-md text-on-surface-variant">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

function StepTracker({ step }: { step: Step }) {
  const items: { key: Step; label: string; number: number }[] = [
    { key: "company", label: "Virksomhed", number: 1 },
    { key: "owner", label: "Din konto", number: 2 },
  ];
  const currentIndex = items.findIndex((item) => item.key === step);

  return (
    <ol className="flex items-center gap-3">
      {items.map((item, index) => {
        const isComplete = currentIndex >= 0 && index < currentIndex;
        const isCurrent = index === currentIndex;
        return (
          <li key={item.key} className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <span
                className={clsx(
                  "flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-label-md font-medium",
                  isCurrent && "bg-tertiary text-on-tertiary",
                  isComplete && "bg-tertiary-container text-on-tertiary-container",
                  !isCurrent && !isComplete && "bg-surface-container text-on-surface-variant"
                )}
                aria-hidden
              >
                {isComplete ? "✓" : item.number}
              </span>
              <span
                className={clsx(
                  "text-body-md",
                  isCurrent ? "font-medium text-on-background" : "text-on-surface-variant"
                )}
              >
                {item.label}
              </span>
            </div>
            {index < items.length - 1 && <span className="h-px w-8 bg-outline-variant" aria-hidden />}
          </li>
        );
      })}
    </ol>
  );
}

export default function OpretKontoPage() {
  const [step, setStep] = useState<Step>("company");
  const [company, setCompany] = useState<CompanyData>(initialCompany);
  const [owner, setOwner] = useState<OwnerData>(initialOwner);
  const [companyErrors, setCompanyErrors] = useState<CompanyErrors>({});
  const [ownerErrors, setOwnerErrors] = useState<OwnerErrors>({});
  const headingRef = useRef<HTMLHeadingElement>(null);
  const isFirstRender = useRef(true);

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    headingRef.current?.focus();
  }, [step]);

  function updateCompany<K extends keyof CompanyData>(key: K, value: CompanyData[K]) {
    setCompany((prev) => ({ ...prev, [key]: value }));
  }

  function updateOwner<K extends keyof OwnerData>(key: K, value: OwnerData[K]) {
    setOwner((prev) => ({ ...prev, [key]: value }));
  }

  function handleCompanySubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const errors = validateCompany(company);
    setCompanyErrors(errors);
    if (Object.keys(errors).length === 0) {
      setStep("owner");
    }
  }

  function handleOwnerSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const errors = validateOwner(owner);
    setOwnerErrors(errors);
    if (Object.keys(errors).length === 0) {
      setStep("success");
    }
  }

  const companyName = company.companyName.trim() || "jeres firma";

  return (
    <div className="bg-background lg:grid lg:min-h-[calc(100vh-4rem)] lg:grid-cols-[420px_1fr]">
      <aside className="bg-tertiary px-container-padding py-section-gap text-on-tertiary lg:flex lg:flex-col lg:justify-center lg:px-12 lg:py-20">
        <p className="font-serif text-headline-lg-mobile lg:text-headline-lg">
          Det system, et rigtigt tømrerfirma bruger hver dag.
        </p>
        <p className="mt-4 text-body-lg text-on-tertiary/85">
          Ugeplan, timeregistrering, kvalitetssikring og materialer i ét system.
        </p>

        <ul className="mt-10 hidden flex-col gap-3 lg:flex">
          {capabilities.map((item) => (
            <li key={item} className="flex items-start gap-3 text-body-md text-on-tertiary/90">
              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-on-tertiary/50" aria-hidden />
              {item}
            </li>
          ))}
        </ul>

        <p className="mt-10 border-t border-on-tertiary/20 pt-6 text-label-md text-on-tertiary/70 lg:mt-12">
          Ingen binding. Intet kreditkort krævet for at komme i gang.
        </p>
      </aside>

      <section className="flex flex-col justify-center px-container-padding py-section-gap lg:px-12 lg:py-20">
        <div className="mx-auto w-full max-w-[440px]">
          {step !== "success" && (
            <div className="mb-8">
              <StepTracker step={step} />
            </div>
          )}

          {step === "company" && (
            <form onSubmit={handleCompanySubmit} noValidate className="animate-nh-rise">
              <h1 ref={headingRef} tabIndex={-1} className="font-serif text-headline-md text-on-background focus:outline-none">
                Virksomhed
              </h1>
              <p className="mt-2 text-body-md text-on-surface-variant">
                Fortæl os om firmaet, så vi kan sætte jeres konto rigtigt op.
              </p>

              <div className="mt-8 flex flex-col gap-5">
                <Field
                  id="companyName"
                  label="Firmanavn"
                  autoComplete="organization"
                  required
                  value={company.companyName}
                  error={companyErrors.companyName}
                  onChange={(event) => updateCompany("companyName", event.target.value)}
                />

                <Field
                  id="cvr"
                  label="CVR-nummer (valgfrit)"
                  placeholder="12345678"
                  inputMode="numeric"
                  autoComplete="off"
                  hint="8 cifre"
                  value={company.cvr}
                  error={companyErrors.cvr}
                  onChange={(event) => updateCompany("cvr", event.target.value)}
                />

                <Field
                  id="address"
                  label="Adresse (valgfrit)"
                  placeholder="Vejnavn og husnummer"
                  autoComplete="street-address"
                  value={company.address}
                  error={companyErrors.address}
                  onChange={(event) => updateCompany("address", event.target.value)}
                />

                <div className="grid grid-cols-[120px_1fr] gap-4">
                  <Field
                    id="postalCode"
                    label="Postnr."
                    placeholder="8000"
                    inputMode="numeric"
                    autoComplete="postal-code"
                    value={company.postalCode}
                    error={companyErrors.postalCode}
                    onChange={(event) => updateCompany("postalCode", event.target.value)}
                  />
                  <Field
                    id="city"
                    label="By"
                    placeholder="Aarhus C"
                    autoComplete="address-level2"
                    value={company.city}
                    error={companyErrors.city}
                    onChange={(event) => updateCompany("city", event.target.value)}
                  />
                </div>
              </div>

              <button type="submit" className={clsx("mt-8 w-full py-3", primaryButtonClasses)}>
                Fortsæt
              </button>
            </form>
          )}

          {step === "owner" && (
            <form onSubmit={handleOwnerSubmit} noValidate className="animate-nh-rise">
              <h1 ref={headingRef} tabIndex={-1} className="font-serif text-headline-md text-on-background focus:outline-none">
                Din konto
              </h1>
              <p className="mt-2 text-body-md text-on-surface-variant">Du bliver ejer af kontoen for {companyName}.</p>

              <div className="mt-8 flex flex-col gap-5">
                <Field
                  id="name"
                  label="Navn"
                  autoComplete="name"
                  required
                  value={owner.name}
                  error={ownerErrors.name}
                  onChange={(event) => updateOwner("name", event.target.value)}
                />

                <Field
                  id="email"
                  label="Email"
                  type="email"
                  placeholder="dig@firma.dk"
                  autoComplete="email"
                  required
                  value={owner.email}
                  error={ownerErrors.email}
                  onChange={(event) => updateOwner("email", event.target.value)}
                />

                <Field
                  id="password"
                  label="Adgangskode"
                  type="password"
                  autoComplete="new-password"
                  hint="Mindst 8 tegn"
                  required
                  value={owner.password}
                  error={ownerErrors.password}
                  onChange={(event) => updateOwner("password", event.target.value)}
                />

                <Field
                  id="confirmPassword"
                  label="Bekræft adgangskode"
                  type="password"
                  autoComplete="new-password"
                  required
                  value={owner.confirmPassword}
                  error={ownerErrors.confirmPassword}
                  onChange={(event) => updateOwner("confirmPassword", event.target.value)}
                />
              </div>

              <label className="mt-6 flex items-start gap-3 text-body-md text-on-surface-variant">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 shrink-0 rounded border-outline-variant text-tertiary focus:outline-none focus:ring-2 focus:ring-tertiary/30"
                  checked={owner.acceptedTerms}
                  onChange={(event) => updateOwner("acceptedTerms", event.target.checked)}
                />
                Jeg accepterer vilkår og privatlivspolitik.
              </label>
              {ownerErrors.acceptedTerms && <p className="mt-1.5 text-label-md text-error">{ownerErrors.acceptedTerms}</p>}

              <div className="mt-8 flex gap-3">
                <button
                  type="button"
                  onClick={() => setStep("company")}
                  className={clsx("px-5 py-3", secondaryButtonClasses)}
                >
                  Tilbage
                </button>
                <button type="submit" className={clsx("flex-1 py-3", primaryButtonClasses)}>
                  Opret konto
                </button>
              </div>
            </form>
          )}

          {step === "success" && (
            <div className="animate-nh-rise">
              <div
                className="mb-6 flex h-12 w-12 items-center justify-center rounded-full bg-tertiary-container text-title-lg font-medium text-on-tertiary-container"
                aria-hidden
              >
                ✓
              </div>
              <h1 ref={headingRef} tabIndex={-1} className="font-serif text-headline-md text-on-background focus:outline-none">
                Tak!
              </h1>
              <p className="mt-3 text-body-lg text-on-surface-variant">
                Vi har modtaget oplysningerne for {companyName}. Vi gennemgår dem og kontakter{" "}
                {owner.email.trim() || "dig"} inden for 1 hverdag for at sætte jeres konto op.
              </p>
              <Link href="/" className={clsx("mt-8 inline-block px-5 py-3", primaryButtonClasses)}>
                Til forsiden
              </Link>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
