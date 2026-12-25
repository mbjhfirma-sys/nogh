import { notFound } from "next/navigation";
import { getQuoteByToken } from "@/lib/data/quotes";
import { PublicQuoteView } from "@/components/quotes/public-quote-view";
import { AcceptRejectForm } from "@/components/quotes/accept-reject-form";
import { Badge } from "@/components/ui/badge";

const DATE_FORMAT = new Intl.DateTimeFormat("da-DK", { dateStyle: "long", timeZone: "Europe/Copenhagen" });

// Genuinely public: no auth()/session call anywhere in this page's call
// chain. getQuoteByToken (lib/data/quotes.ts) takes no AppSession at all -
// the opaque token in the URL is the sole authorization boundary.
export default async function PublicQuotePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const quote = await getQuoteByToken(token);
  if (!quote) notFound();

  return (
    <div className="min-h-screen bg-surface">
      <div className="max-w-3xl mx-auto px-container-padding py-12 space-y-8">
        <PublicQuoteView quote={quote} />
        {quote.status === "sent" ? (
          <AcceptRejectForm token={token} />
        ) : (
          <RespondedState
            status={quote.status}
            respondedAt={quote.respondedAt}
            rejectionReason={quote.rejectionReason}
          />
        )}
      </div>
    </div>
  );
}

function RespondedState({
  status,
  respondedAt,
  rejectionReason,
}: {
  status: "accepted" | "rejected" | "draft";
  respondedAt: Date | null;
  rejectionReason: string | null;
}) {
  const respondedOn = respondedAt ? DATE_FORMAT.format(respondedAt) : null;

  if (status === "accepted") {
    return (
      <div className="space-y-2">
        <Badge variant="success">Accepteret</Badge>
        <p className="font-body-md text-body-md text-on-surface">
          Tak! Du har allerede accepteret dette tilbud{respondedOn ? ` den ${respondedOn}` : ""}.
        </p>
      </div>
    );
  }

  if (status === "rejected") {
    return (
      <div className="space-y-2">
        <Badge variant="error">Afvist</Badge>
        <p className="font-body-md text-body-md text-on-surface">
          Du har allerede afvist dette tilbud{respondedOn ? ` den ${respondedOn}` : ""}.
        </p>
        {rejectionReason && (
          <p className="font-body-md text-body-md text-on-surface-variant">Begrundelse: {rejectionReason}</p>
        )}
      </div>
    );
  }

  return (
    <p className="font-body-md text-body-md text-on-surface-variant">
      Dette tilbud er endnu ikke sendt.
    </p>
  );
}
