import Link from "next/link";
import { clsx } from "clsx";

/** A carpenter's folding rule (tommestok), hinged into an S: two straight bars and a rivet at each hinge. */
export function LogoMark({ className, post = "#221813", brace = "#b23a0e" }: { className?: string; post?: string; brace?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <path
        d="M23 6 L11 6 Q7 6 7 10 Q7 14 11 14 L21 14 Q25 14 25 18 Q25 22 21 22 L9 22"
        fill="none"
        stroke={post}
        strokeWidth={5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="11" cy="14" r="2" fill={brace} />
      <circle cx="21" cy="22" r="2" fill={brace} />
    </svg>
  );
}

export function Logo({ inverted = false }: { inverted?: boolean }) {
  return (
    <span className={clsx("flex items-center gap-2.5 text-[23px] font-semibold tracking-[-0.03em]", inverted ? "text-white" : "text-mk-ink")}>
      <LogoMark className="h-7 w-7" post={inverted ? "#f0cd8d" : undefined} brace={inverted ? "#d9622f" : undefined} />
      Simpledesk
    </span>
  );
}

export function CheckIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" className={className} fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
      <path d="M3.5 10.5 8 15 16.5 5.5" />
    </svg>
  );
}

const buttonBase =
  "inline-flex items-center justify-center rounded-[7px] font-semibold transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2";
const buttonVariants = {
  primary: "bg-mk-rust text-white hover:bg-mk-rust-dark focus-visible:outline-mk-rust",
  outline: "border-2 border-mk-rust text-mk-rust hover:bg-mk-rust hover:text-white focus-visible:outline-mk-rust",
  "outline-light": "border-2 border-white/80 text-white hover:bg-white hover:text-mk-tar focus-visible:outline-white",
} as const;
const buttonSizes = {
  sm: "h-11 px-5 text-[15px]",
  lg: "h-14 px-8 text-[17px]",
} as const;

export function buttonClasses(variant: keyof typeof buttonVariants = "primary", size: keyof typeof buttonSizes = "lg") {
  return clsx(buttonBase, buttonVariants[variant], buttonSizes[size]);
}

export function SignupButtons({ dark = false, className }: { dark?: boolean; className?: string }) {
  return (
    <div className={clsx("flex flex-wrap gap-3 sm:gap-4", className)}>
      <Link href="/opret-konto" className={buttonClasses("primary")}>
        Prøv gratis
      </Link>
      <Link href="/priser" className={buttonClasses(dark ? "outline-light" : "outline")}>
        Se priser
      </Link>
    </div>
  );
}
