import { NextResponse } from "next/server";
import { getQuoteByToken } from "@/lib/data/quotes";
import { renderQuotePdf } from "@/lib/quote-pdf";

// Genuinely public, same as the page this serves alongside: no auth()/
// session call anywhere in this handler's call chain - the opaque token in
// the URL is the sole authorization boundary. Re-resolves the token and
// renders fresh on every request rather than streaming a stored file, so a
// download always reflects the quote's current state (e.g. after accept/
// reject) rather than a snapshot from whenever it was first generated.
export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const quote = await getQuoteByToken(token);
  if (!quote) {
    return new NextResponse(null, { status: 404 });
  }

  const pdf = await renderQuotePdf({
    quote,
    organizationName: quote.organizationName,
    customerName: quote.customerName,
    customerAddress: quote.customerAddress,
    lineItems: quote.lineItems,
  });

  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="Tilbud-${quote.quoteNumber}.pdf"`,
    },
  });
}
