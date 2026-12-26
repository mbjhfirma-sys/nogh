import { NextResponse } from "next/server";
import { requireOwnerSession } from "@/lib/data/session";
import { getInvoicePdfData } from "@/lib/data/invoices";
import { renderInvoicePdf } from "@/lib/invoice-pdf";

// The owner's counterpart to the (not-yet-built) customer-facing PDF route -
// gated by session instead of token, so it works in every status, including
// a draft that has no accessToken yet. Mirrors app/(owner)/tilbud/[id]/pdf/route.ts.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const invoiceId = Number(id);
  if (!Number.isInteger(invoiceId)) return new NextResponse(null, { status: 404 });

  const session = await requireOwnerSession();
  let data;
  try {
    data = await getInvoicePdfData(session, invoiceId);
  } catch {
    return new NextResponse(null, { status: 404 });
  }

  const pdf = await renderInvoicePdf(data);
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="Faktura-${data.invoice.invoiceNumber}.pdf"`,
    },
  });
}
