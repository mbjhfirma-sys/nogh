"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent, InputHTMLAttributes } from "react";
import { clsx } from "clsx";
import { CheckIcon } from "@/components/marketing/brand";
import { LoginLoader } from "@/components/login-loader";
import { signUpAction } from "./actions";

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
  "h-[52px] w-full rounded-[7px] border bg-white px-4 text-[17px] text-mk-ink placeholder:text-mk-body/60 transition focus:outline-none focus:ring-2 focus:ring-mk-rust/30";

function fieldBorderClasses(hasError: boolean) {
  return hasError ? "border-error focus:border-error" : "border-[#b5a99f] focus:border-mk-rust";
}

const primaryButtonClasses =
  "rounded-[7px] bg-mk-rust text-[17px] font-semibold text-white transition-colors hover:bg-mk-rust-dark focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mk-rust";

const secondaryButtonClasses =
  "rounded-[7px] border-2 border-mk-rust text-[17px] font-semibold text-mk-rust transition-colors hover:bg-mk-rust hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mk-rust";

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
      <label htmlFor={id} className="mb-2 block text-[16px] font-semibold text-mk-ink">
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
        <p id={`${id}-error`} className="mt-1.5 text-[14px] text-error">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="mt-1.5 text-[14px] text-mk-body">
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
                  "flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[14px] font-medium",
                  isCurrent && "bg-mk-rust text-white",
                  isComplete && "bg-mk-pine text-mk-ink",
                  !isCurrent && !isComplete && "border border-[#b5a99f] text-mk-body"
                )}
                aria-hidden
              >
                {isComplete ? "✓" : item.number}
              </span>
              <span
                className={clsx(
                  "text-[16px]",
                  isCurrent ? "font-semibold text-mk-ink" : "text-mk-body"
                )}
              >
                {item.label}
              </span>
            </div>
            {index < items.length - 1 && <span className="h-px w-8 bg-mk-line" aria-hidden />}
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
  const [submitting, setSubmitting] = useState(false);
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

  async function handleOwnerSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const errors = validateOwner(owner);
    setOwnerErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSubmitting(true);
    const result = await signUpAction({
      companyName: company.companyName,
      cvr: company.cvr,
      address: company.address,
      postalCode: company.postalCode,
      city: company.city,
      name: owner.name,
      email: owner.email,
      password: owner.password,
      acceptedTerms: owner.acceptedTerms,
    });
    if (result.error) {
      setSubmitting(false);
      setOwnerErrors({ email: result.error });
      return;
    }
    setStep("success");
  }

  const companyName = company.companyName.trim() || "jeres firma";

  if (step === "success") {
    // The account is real by the time this renders (signUpAction already
    // created the organization/owner rows and signed the owner in
    // server-side) - so this can't claim "we received your details, we'll
    // contact you within 1 business day" the way the old placeholder copy
    // did. That described a sales-assisted signup this app never built. Go
    // straight to the dashboard instead, via the same full-page navigation
    // the login page uses (see components/login-loader.tsx / app/login/
    // page.tsx - a soft router.push can replay a stale unauthenticated
    // render instead of picking up the session cookie signUpAction just set).
    return <LoginLoader orgName={null} onFinished={() => window.location.assign("/")} />;
  }

  return (
    <div className="lg:grid lg:min-h-[calc(100vh-72px)] lg:grid-cols-[minmax(420px,0.8fr)_1fr]">
      <aside className="relative overflow-hidden bg-mk-tar px-5 py-12 text-white md:px-8 lg:flex lg:flex-col lg:px-14 lg:py-20">
        <p className="max-w-[14ch] text-balance font-serif text-mk-h2">
          Saml ugen, timerne og byggesagerne
        </p>
        <p className="mt-5 max-w-[40ch] text-mk-copy text-white/80">
          Udviklet ud fra et værktøj, som et dansk tømrerfirma bruger hver dag.
        </p>

        <ul className="mt-10 hidden flex-col gap-4 lg:flex">
          {capabilities.map((item) => (
            <li key={item} className="flex items-start gap-3 text-[17px]">
              <CheckIcon className="mt-0.5 h-5 w-5 shrink-0 text-mk-pine" />
              {item}
            </li>
          ))}
        </ul>

        <p className="mt-8 text-[15px] text-white/75 lg:mt-10">
          Ingen binding. Intet kreditkort krævet for at komme i gang.
        </p>

        {/* The frame at the foot of the panel gains a truss for every completed step. */}
        <svg viewBox="0 0 420 190" className="mt-auto hidden w-full pt-12 lg:block" fill="none" stroke="#f0cd8d" strokeWidth="9" aria-hidden="true">
          <path d="M0 184H420M20 184V84M96 184V84M172 184V84M248 184V84M324 184V84M400 184V84M4 82H416" />
          <path
            d="M-6 90 210 8 426 90M138 82 210 12 282 82"
            className="transition-opacity duration-700"
            opacity={step === "company" ? 0.18 : 1}
          />
        </svg>
      </aside>

      <section className="flex flex-col justify-center px-5 py-14 md:px-8 lg:px-12 lg:py-20">
        <div className="mx-auto w-full max-w-[480px]">
          <div className="mb-8">
            <StepTracker step={step} />
          </div>

          {step === "company" && (
            <form onSubmit={handleCompanySubmit} noValidate className="animate-nh-rise">
              <h1 ref={headingRef} tabIndex={-1} className="font-serif text-mk-h2 focus:outline-none">
                Virksomhed
              </h1>
              <p className="mt-3 text-mk-copy text-mk-body">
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

              <button type="submit" className={clsx("mt-8 w-full py-4", primaryButtonClasses)}>
                Fortsæt
              </button>
            </form>
          )}

          {step === "owner" && (
            <form onSubmit={handleOwnerSubmit} noValidate className="animate-nh-rise">
              <h1 ref={headingRef} tabIndex={-1} className="font-serif text-mk-h2 focus:outline-none">
                Din konto
              </h1>
              <p className="mt-3 text-mk-copy text-mk-body">Du bliver ejer af kontoen for {companyName}.</p>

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

              <label className="mt-6 flex items-start gap-3 text-[16px] text-mk-body">
                <input
                  type="checkbox"
                  className="mt-0.5 h-5 w-5 shrink-0 accent-mk-rust"
                  checked={owner.acceptedTerms}
                  onChange={(event) => updateOwner("acceptedTerms", event.target.checked)}
                />
                Jeg accepterer vilkår og privatlivspolitik.
              </label>
              {ownerErrors.acceptedTerms && <p className="mt-1.5 text-[14px] text-error">{ownerErrors.acceptedTerms}</p>}

              <div className="mt-8 flex gap-3">
                <button
                  type="button"
                  onClick={() => setStep("company")}
                  disabled={submitting}
                  className={clsx("px-6 py-4 disabled:opacity-50", secondaryButtonClasses)}
                >
                  Tilbage
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className={clsx("flex-1 py-4 disabled:opacity-70", primaryButtonClasses)}
                >
                  {submitting ? "Opretter konto…" : "Opret konto"}
                </button>
              </div>
            </form>
          )}
        </div>
      </section>
    </div>
  );
}
