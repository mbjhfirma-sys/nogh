import { Document, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import type { Invoice, InvoiceLineItem } from "./data/invoices";
import { computeQuoteTotals } from "./quote-calculations";

export type InvoicePdfData = {
  invoice: Pick<Invoice, "invoiceNumber" | "issuedAt" | "dueAt">;
  /** The tenant the invoice is from - what the customer sees as the sender. */
  organizationName: string;
  customerName: string;
  lineItems: InvoiceLineItem[];
};

const DATE_FORMAT = new Intl.DateTimeFormat("da-DK", { dateStyle: "long", timeZone: "Europe/Copenhagen" });
const AMOUNT_FORMAT = new Intl.NumberFormat("da-DK", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const QUANTITY_FORMAT = new Intl.NumberFormat("da-DK", { maximumFractionDigits: 2 });

function formatKr(amount: number): string {
  return `${AMOUNT_FORMAT.format(amount)} kr.`;
}

function formatQuantity(quantity: number): string {
  return QUANTITY_FORMAT.format(quantity);
}

function formatDate(dateString: string | null): string {
  if (!dateString) return "-";
  return DATE_FORMAT.format(new Date(`${dateString}T00:00:00`));
}

const styles = StyleSheet.create({
  page: { padding: 40, fontSize: 10, fontFamily: "Helvetica" },
  header: { marginBottom: 20 },
  company: { fontSize: 18, fontFamily: "Helvetica-Bold" },
  invoiceMeta: { marginTop: 4, color: "#444444" },
  customerBlock: { marginBottom: 20 },
  table: { marginTop: 10 },
  tableRow: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: "#dddddd", paddingVertical: 4 },
  tableHeaderRow: { fontFamily: "Helvetica-Bold", borderBottomWidth: 1, borderBottomColor: "#000000" },
  descriptionCell: { flex: 3 },
  numberCell: { flex: 1, textAlign: "right" },
  totalsBlock: { marginTop: 16, alignItems: "flex-end" },
  totalsRow: { flexDirection: "row", width: 220, justifyContent: "space-between", paddingVertical: 2 },
  totalsRowBold: { fontFamily: "Helvetica-Bold", borderTopWidth: 1, borderTopColor: "#000000", paddingTop: 4, marginTop: 2 },
});

type PdfLineItem = {
  description: string;
  quantity: number;
  sellPricePerUnit: number;
  lineSellTotal: number;
};

function TotalsRow({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <View style={bold ? [styles.totalsRow, styles.totalsRowBold] : styles.totalsRow}>
      <Text>{label}</Text>
      <Text>{value}</Text>
    </View>
  );
}

function InvoicePdfDocument(props: {
  invoiceNumber: string;
  issuedAt: string | null;
  dueAt: string | null;
  organizationName: string;
  customerName: string;
  lineItems: PdfLineItem[];
  sellTotal: number;
  vatAmount: number;
  totalInclVat: number;
}) {
  return (
    <Document>
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <Text style={styles.company}>{props.organizationName}</Text>
          <Text style={styles.invoiceMeta}>Faktura {props.invoiceNumber}</Text>
          <Text style={styles.invoiceMeta}>Udstedt {formatDate(props.issuedAt)}</Text>
          <Text style={styles.invoiceMeta}>Forfalder {formatDate(props.dueAt)}</Text>
        </View>

        <View style={styles.customerBlock}>
          <Text>{props.customerName}</Text>
        </View>

        <View style={styles.table}>
          <View style={[styles.tableRow, styles.tableHeaderRow]}>
            <Text style={styles.descriptionCell}>Beskrivelse</Text>
            <Text style={styles.numberCell}>Antal</Text>
            <Text style={styles.numberCell}>Stk. pris</Text>
            <Text style={styles.numberCell}>I alt</Text>
          </View>
          {props.lineItems.map((item, index) => (
            <View style={styles.tableRow} key={index}>
              <Text style={styles.descriptionCell}>{item.description}</Text>
              <Text style={styles.numberCell}>{formatQuantity(item.quantity)}</Text>
              <Text style={styles.numberCell}>{formatKr(item.sellPricePerUnit)}</Text>
              <Text style={styles.numberCell}>{formatKr(item.lineSellTotal)}</Text>
            </View>
          ))}
        </View>

        <View style={styles.totalsBlock}>
          <TotalsRow label="Subtotal" value={formatKr(props.sellTotal)} />
          <TotalsRow label="Moms (25%)" value={formatKr(props.vatAmount)} />
          <TotalsRow label="Total inkl. moms" value={formatKr(props.totalInclVat)} bold />
        </View>
      </Page>
    </Document>
  );
}

export async function renderInvoicePdf(data: InvoicePdfData): Promise<Buffer> {
  const totals = computeQuoteTotals(data.lineItems, null);

  // Destructure only the sell-side fields a customer is allowed to see - an
  // item's costPricePerUnit (and the cost/coverage fields on totals above)
  // is deliberately never read here, same discipline as lib/quote-pdf.tsx's
  // own renderQuotePdf.
  const lineItems: PdfLineItem[] = data.lineItems.map(({ description, quantity, sellPricePerUnit }) => ({
    description,
    quantity,
    sellPricePerUnit,
    lineSellTotal: quantity * sellPricePerUnit,
  }));

  return renderToBuffer(
    <InvoicePdfDocument
      invoiceNumber={data.invoice.invoiceNumber}
      issuedAt={data.invoice.issuedAt}
      dueAt={data.invoice.dueAt}
      organizationName={data.organizationName}
      customerName={data.customerName}
      lineItems={lineItems}
      sellTotal={totals.sellTotal}
      vatAmount={totals.vatAmount}
      totalInclVat={totals.totalInclVat}
    />
  );
}
