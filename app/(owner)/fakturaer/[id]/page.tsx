import { notFound } from "next/navigation";
import { requireOwnerSession } from "@/lib/data/session";
import { getInvoice } from "@/lib/data/invoices";
import { listCustomers } from "@/lib/data/customers";
import { InvoiceDetail } from "@/components/invoices/invoice-detail";

export default async function InvoiceDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const invoiceId = Number(id);
  if (!Number.isInteger(invoiceId)) notFound();

  const session = await requireOwnerSession();
  let invoice;
  try {
    invoice = await getInvoice(session, invoiceId);
  } catch {
    notFound();
  }

  const customers = await listCustomers(session);
  const customer = customers.find((c) => c.id === invoice.customerId);

  return <InvoiceDetail invoice={invoice} customerName={customer?.name ?? "Ukendt kunde"} customerEmail={customer?.email ?? null} />;
}
