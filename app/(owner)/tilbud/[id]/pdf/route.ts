import { NextResponse } from "next/server";
import { requireOwnerSession } from "@/lib/data/session";
import { getQuotePdfData } from "@/lib/data/quotes";
import { renderQuotePdf } from "@/lib/quote-pdf";

// The owner's counterpart to app/tilbud-svar/[token]/pdf/route.ts, gated by
// session instead of token - so it works in every status, including a draft
// that has no token yet and a superseded quote whose token was revoked.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const quoteId = Number(id);
  if (!Number.isInteger(quoteId)) return new NextResponse(null, { status: 404 });

  const session = await requireOwnerSession();
  let data;
  try {
    data = await getQuotePdfData(session, quoteId);
  } catch {
    return new NextResponse(null, { status: 404 });
  }

  const pdf = await renderQuotePdf(data);
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="Tilbud-${data.quote.quoteNumber}.pdf"`,
    },
  });
}
