import { LogoMark } from "@/components/marketing/brand";

export function OrgLogo({
  name,
  logoUrl,
  className,
}: {
  name: string;
  logoUrl: string | null;
  className?: string;
}) {
  if (logoUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={logoUrl} alt={name} className={className} />;
  }
  return (
    <span className="flex items-center gap-2 text-base font-semibold tracking-[-0.02em]">
      <LogoMark className={className} />
      Simpledesk
    </span>
  );
}
