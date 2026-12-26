import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getQaChecklistByToken } from "@/lib/data/qa-checklists";
import { PublicQaView } from "@/components/qa/public-qa-view";
import { SignForm } from "@/components/qa/sign-form";
import { Badge } from "@/components/ui/badge";

const DATE_FORMAT = new Intl.DateTimeFormat("da-DK", { dateStyle: "long", timeZone: "Europe/Copenhagen" });

// Shared by generateMetadata and the page, so one request looks the checklist up once.
const loadChecklist = cache(getQaChecklistByToken);

// This route sits outside both route groups, so without its own metadata it
// would inherit the root layout's, which names one specific tenant.
export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params;
  // A failed lookup is the page's own to report, not the title's.
  const checklist = await loadChecklist(token).catch(() => null);
  if (!checklist) return { title: "Kvalitetssikring", description: "Kvalitetssikring" };
  return {
    title: `Kvalitetssikringsrapport fra ${checklist.organizationName}`,
    description: `${checklist.projectName}, version ${checklist.version}`,
  };
}

// Genuinely public: no auth()/session call anywhere in this page's call
// chain. getQaChecklistByToken (lib/data/qa-checklists.ts) takes no
// AppSession at all - the opaque token in the URL is the sole authorization
// boundary.
export default async function PublicQaChecklistPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const checklist = await loadChecklist(token);
  if (!checklist) notFound();

  return (
    <div className="min-h-screen bg-surface">
      <div className="max-w-3xl mx-auto px-container-padding py-12 space-y-8">
        <PublicQaView checklist={checklist} />
        {checklist.status === "sent" ? (
          <SignForm token={token} />
        ) : (
          <SignedState status={checklist.status} signedAt={checklist.signedAt} signedByName={checklist.signedByName} />
        )}
      </div>
    </div>
  );
}

function SignedState({
  status,
  signedAt,
  signedByName,
}: {
  status: "signed" | "draft";
  signedAt: Date | null;
  signedByName: string | null;
}) {
  if (status === "signed") {
    const signedOn = signedAt ? DATE_FORMAT.format(signedAt) : null;
    return (
      <div className="space-y-2">
        <Badge variant="success">Underskrevet</Badge>
        <p className="font-body-md text-body-md text-on-surface">
          Tak! Rapporten er allerede underskrevet{signedByName ? ` af ${signedByName}` : ""}
          {signedOn ? ` den ${signedOn}` : ""}.
        </p>
      </div>
    );
  }

  return <p className="font-body-md text-body-md text-on-surface-variant">Denne rapport er endnu ikke sendt.</p>;
}
