import { requireOwnerSession } from "@/lib/data/session";
import { listInvoices, getInvoice, getInvoicesNeedingReminder } from "@/lib/data/invoices";
import { listCustomers } from "@/lib/data/customers";
import { listQuotes } from "@/lib/data/quotes";
import { listProjects } from "@/lib/data/projects";
import { InvoiceList } from "@/components/invoices/invoice-list";
import { buildInvoiceListRows } from "./invoice-list-rows";

export default async function FakturaerPage() {
  const session = await requireOwnerSession();
  const [invoices, customers, quotes, projects, remindersDue] = await Promise.all([
    listInvoices(session),
    listCustomers(session),
    listQuotes(session),
    listProjects(session),
    getInvoicesNeedingReminder(session),
  ]);

  // listInvoices doesn't join line items (it's a plain list query), so each
  // row's total needs its own getInvoice call to get the line items
  // computeQuoteTotals needs - same N+1-but-small-list tradeoff as
  // app/(owner)/tilbud/page.tsx's own buildQuoteListRows call.
  const lineItemsByInvoiceId = new Map(
    await Promise.all(
      invoices.map(async (invoice) => [invoice.id, (await getInvoice(session, invoice.id)).lineItems] as const)
    )
  );
  const customerNameById = new Map(customers.map((customer) => [customer.id, customer.name]));

  const rows = buildInvoiceListRows(invoices, customerNameById, lineItemsByInvoiceId);

  const invoicedQuoteIds = new Set(
    invoices.map((invoice) => invoice.quoteId).filter((id): id is number => id !== null)
  );
  const availableQuotes = quotes
    .filter((quote) => quote.status === "accepted" && !invoicedQuoteIds.has(quote.id))
    .map((quote) => ({
      id: quote.id,
      quoteNumber: quote.quoteNumber,
      title: quote.title,
      customerName: customerNameById.get(quote.customerId) ?? "Ukendt kunde",
    }));

  const availableProjects = projects
    .filter((project) => project.customerId !== null)
    .map((project) => ({
      id: project.id,
      name: project.name,
      address: project.address,
      customerName: customerNameById.get(project.customerId!) ?? "Ukendt kunde",
    }));

  const remindersDueRows = remindersDue.map((invoice) => ({
    id: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    customerName: customerNameById.get(invoice.customerId) ?? "Ukendt kunde",
  }));

  return (
    <InvoiceList
      rows={rows}
      remindersDue={remindersDueRows}
      availableQuotes={availableQuotes}
      availableProjects={availableProjects}
    />
  );
}
