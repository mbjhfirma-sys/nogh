import { Document, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import type { Quote, QuoteLineItem } from "./data/quotes";
import { computeQuoteTotals, groupLineItemsBySection } from "./quote-calculations";

export type QuotePdfData = {
  quote: Pick<Quote, "quoteNumber" | "version" | "title" | "discountPercent" | "template">;
  /** The tenant the quote is from - what the customer sees as the sender. */
  organizationName: string;
  customerName: string;
  customerAddress: string | null;
  lineItems: QuoteLineItem[];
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

const styles = StyleSheet.create({
  page: { padding: 40, fontSize: 10, fontFamily: "Helvetica" },
  header: { marginBottom: 20 },
  company: { fontSize: 18, fontFamily: "Helvetica-Bold" },
  quoteMeta: { marginTop: 4, color: "#444444" },
  title: { marginTop: 8, fontSize: 14, fontFamily: "Helvetica-Bold" },
  date: { marginTop: 4, color: "#444444" },
  customerBlock: { marginBottom: 20 },
  table: { marginTop: 10 },
  tableRow: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: "#dddddd", paddingVertical: 4 },
  tableHeaderRow: { fontFamily: "Helvetica-Bold", borderBottomWidth: 1, borderBottomColor: "#000000" },
  descriptionCell: { flex: 3 },
  unitCell: { flex: 1 },
  numberCell: { flex: 1, textAlign: "right" },
  sectionHeading: { fontFamily: "Helvetica-Bold", marginTop: 8, marginBottom: 2 },
  totalsBlock: { marginTop: 16, alignItems: "flex-end" },
  totalsRow: { flexDirection: "row", width: 220, justifyContent: "space-between", paddingVertical: 2 },
  totalsRowBold: { fontFamily: "Helvetica-Bold", borderTopWidth: 1, borderTopColor: "#000000", paddingTop: 4, marginTop: 2 },
});

type PdfLineItem = {
  description: string;
  quantity: number;
  unit: string | null;
  sellPricePerUnit: number;
  lineSellTotal: number;
  sectionName: string | null;
  position: number;
};

function TotalsRow({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <View style={bold ? [styles.totalsRow, styles.totalsRowBold] : styles.totalsRow}>
      <Text>{label}</Text>
      <Text>{value}</Text>
    </View>
  );
}

function QuotePdfDocument(props: {
  quoteNumber: string;
  version: number;
  title: string;
  template: Quote["template"];
  organizationName: string;
  customerName: string;
  customerAddress: string | null;
  lineItems: PdfLineItem[];
  sellTotal: number;
  discountPercent: number | null;
  discountAmount: number;
  vatAmount: number;
  totalInclVat: number;
}) {
  const hasDiscount = props.discountPercent != null && props.discountPercent !== 0;
  const showUnit = props.template !== "minimal";
  const showSectionSubtotals = props.template === "detailed";

  return (
    <Document>
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <Text style={styles.company}>{props.organizationName}</Text>
          <Text style={styles.quoteMeta}>
            Tilbud {props.quoteNumber} &middot; version {props.version}
          </Text>
          <Text style={styles.title}>{props.title}</Text>
          <Text style={styles.date}>{DATE_FORMAT.format(new Date())}</Text>
        </View>

        <View style={styles.customerBlock}>
          <Text>{props.customerName}</Text>
          {props.customerAddress ? <Text>{props.customerAddress}</Text> : null}
        </View>

        <View style={styles.table}>
          <View style={[styles.tableRow, styles.tableHeaderRow]}>
            <Text style={styles.descriptionCell}>Beskrivelse</Text>
            <Text style={styles.numberCell}>Antal</Text>
            {showUnit ? <Text style={styles.unitCell}>Enhed</Text> : null}
            <Text style={styles.numberCell}>Stk. pris</Text>
            <Text style={styles.numberCell}>I alt</Text>
          </View>
          {groupLineItemsBySection(props.lineItems).map((group) => {
            const sectionSubtotal = group.items.reduce((sum, item) => sum + item.lineSellTotal, 0);
            return (
              <View key={group.sectionName ?? "__ungrouped__"}>
                {group.sectionName !== null ? (
                  <Text style={styles.sectionHeading}>{group.sectionName}</Text>
                ) : null}
                {group.items.map((item, index) => (
                  <View style={styles.tableRow} key={index}>
                    <Text style={styles.descriptionCell}>{item.description}</Text>
                    <Text style={styles.numberCell}>{formatQuantity(item.quantity)}</Text>
                    {showUnit ? <Text style={styles.unitCell}>{item.unit ?? ""}</Text> : null}
                    <Text style={styles.numberCell}>{formatKr(item.sellPricePerUnit)}</Text>
                    <Text style={styles.numberCell}>{formatKr(item.lineSellTotal)}</Text>
                  </View>
                ))}
                {showSectionSubtotals && group.sectionName !== null ? (
                  <View style={styles.tableRow}>
                    <Text style={styles.descriptionCell}>{`Subtotal (${group.sectionName})`}</Text>
                    <Text style={styles.numberCell} />
                    {showUnit ? <Text style={styles.unitCell} /> : null}
                    <Text style={styles.numberCell} />
                    <Text style={styles.numberCell}>{formatKr(sectionSubtotal)}</Text>
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>

        <View style={styles.totalsBlock}>
          <TotalsRow label="Subtotal" value={formatKr(props.sellTotal)} />
          {hasDiscount ? (
            <TotalsRow
              label={`Rabat (${QUANTITY_FORMAT.format(props.discountPercent ?? 0)}%)`}
              value={`-${formatKr(props.discountAmount)}`}
            />
          ) : null}
          <TotalsRow label="Moms (25%)" value={formatKr(props.vatAmount)} />
          <TotalsRow label="Total inkl. moms" value={formatKr(props.totalInclVat)} bold />
        </View>
      </Page>
    </Document>
  );
}

export async function renderQuotePdf(data: QuotePdfData): Promise<Buffer> {
  const totals = computeQuoteTotals(data.lineItems, data.quote.discountPercent ?? null);
  const discountAmount = totals.sellTotal - totals.discountedSellTotal;

  // Destructure only the sell-side fields a customer is allowed to see - an
  // item's costPricePerUnit (and the cost/coverage fields on totals above)
  // is deliberately never read here, so it can't reach the component tree.
  const lineItems: PdfLineItem[] = data.lineItems.map(
    ({ description, quantity, unit, sellPricePerUnit, sectionName, position }) => ({
      description,
      quantity,
      unit,
      sellPricePerUnit,
      lineSellTotal: quantity * sellPricePerUnit,
      sectionName,
      position,
    })
  );

  return renderToBuffer(
    <QuotePdfDocument
      quoteNumber={data.quote.quoteNumber}
      version={data.quote.version}
      title={data.quote.title}
      template={data.quote.template}
      organizationName={data.organizationName}
      customerName={data.customerName}
      customerAddress={data.customerAddress}
      lineItems={lineItems}
      sellTotal={totals.sellTotal}
      discountPercent={data.quote.discountPercent ?? null}
      discountAmount={discountAmount}
      vatAmount={totals.vatAmount}
      totalInclVat={totals.totalInclVat}
    />
  );
}
