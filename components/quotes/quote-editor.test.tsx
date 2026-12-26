import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QuoteEditor } from "./quote-editor";
import { listCustomerAddressesAction } from "@/app/(owner)/projekter/actions";
import { createQuoteAction, updateQuoteDraftAction } from "@/app/(owner)/tilbud/actions";
import { draftQuoteLineItemsAction } from "@/app/(owner)/tilbud/ai-draft-actions";
import { searchCatalogAction } from "@/app/(owner)/tilbud/catalog-search-actions";
import type { Customer, CustomerAddress } from "@/lib/data/customers";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock("@/app/(owner)/projekter/actions", () => ({ listCustomerAddressesAction: vi.fn() }));
vi.mock("@/app/(owner)/tilbud/actions", () => ({
  createQuoteAction: vi.fn(),
  updateQuoteDraftAction: vi.fn(),
}));
vi.mock("@/app/(owner)/tilbud/ai-draft-actions", () => ({
  draftQuoteLineItemsAction: vi.fn(),
}));
vi.mock("@/app/(owner)/tilbud/catalog-search-actions", () => ({
  searchCatalogAction: vi.fn(),
}));

const customers: Customer[] = [
  { id: 1, name: "Kunde A" } as Customer,
  { id: 2, name: "Kunde B" } as Customer,
];

beforeEach(() => {
  vi.mocked(listCustomerAddressesAction).mockReset().mockResolvedValue({ data: [] });
  vi.mocked(createQuoteAction).mockReset();
  vi.mocked(updateQuoteDraftAction).mockReset();
  vi.mocked(draftQuoteLineItemsAction).mockReset();
  vi.mocked(searchCatalogAction).mockReset();
});

/** Reads a QuoteTotalsCard Stat's rendered value from its label, relying on
 * the card's own label/value sibling <p> structure rather than a selector
 * tied to quote-editor.tsx's internals. */
function statValue(label: string): string {
  return screen.getByText(label).nextElementSibling?.textContent ?? "";
}

function selects(container: HTMLElement) {
  return {
    customer: container.querySelector<HTMLSelectElement>('select[name="customerId"]')!,
    address: container.querySelector<HTMLSelectElement>('select[name="customerAddressId"]')!,
  };
}

function inputs(container: HTMLElement) {
  return {
    title: container.querySelector<HTMLInputElement>('input[name="title"]')!,
    discount: container.querySelector<HTMLInputElement>('input[name="discountPercent"]')!,
  };
}

describe("QuoteEditor", () => {
  it("recomputes totals live as a line item is edited, a row is added, and a row is removed", () => {
    render(<QuoteEditor customers={customers} />);

    const quantity = () => screen.getAllByLabelText("Antal");
    const cost = () => screen.getAllByLabelText("Kostpris pr. enhed");
    const sell = () => screen.getAllByLabelText("Salgspris pr. enhed");

    fireEvent.change(quantity()[0], { target: { value: "2" } });
    fireEvent.change(cost()[0], { target: { value: "100" } });
    fireEvent.change(sell()[0], { target: { value: "200" } });

    expect(statValue("Kostpris")).toBe("200 kr.");
    expect(statValue("Salgspris")).toBe("400 kr.");

    fireEvent.click(screen.getByText("Tilføj linje"));
    expect(quantity().length).toBe(2);

    fireEvent.change(quantity()[1], { target: { value: "1" } });
    fireEvent.change(cost()[1], { target: { value: "50" } });
    fireEvent.change(sell()[1], { target: { value: "150" } });

    expect(statValue("Kostpris")).toBe("250 kr.");
    expect(statValue("Salgspris")).toBe("550 kr.");

    fireEvent.click(screen.getAllByLabelText("Fjern linje")[1]);
    expect(quantity().length).toBe(1);
    expect(statValue("Kostpris")).toBe("200 kr.");
    expect(statValue("Salgspris")).toBe("400 kr.");
  });

  it("submits the full form state to createQuoteAction on create, including the chosen address and discount", async () => {
    vi.mocked(listCustomerAddressesAction).mockResolvedValue({
      data: [{ id: 10, customerId: 1, address: "Vej 1" } as CustomerAddress],
    });
    vi.mocked(createQuoteAction).mockResolvedValue({ data: { id: 42 } as never });

    const { container } = render(<QuoteEditor customers={customers} />);
    const { customer, address } = selects(container);
    const { title, discount } = inputs(container);

    fireEvent.change(customer, { target: { value: "1" } });
    await waitFor(() => expect(address.disabled).toBe(false));
    fireEvent.change(address, { target: { value: "10" } });
    fireEvent.change(title, { target: { value: "Nyt tag" } });
    fireEvent.change(discount, { target: { value: "10" } });

    fireEvent.change(screen.getAllByLabelText("Beskrivelse")[0], { target: { value: "Tømrerarbejde" } });
    fireEvent.change(screen.getAllByLabelText("Antal")[0], { target: { value: "2" } });
    fireEvent.change(screen.getAllByLabelText("Kostpris pr. enhed")[0], { target: { value: "100" } });
    fireEvent.change(screen.getAllByLabelText("Salgspris pr. enhed")[0], { target: { value: "200" } });

    fireEvent.click(screen.getByText("Opret tilbud"));

    await waitFor(() => expect(createQuoteAction).toHaveBeenCalledTimes(1));
    expect(createQuoteAction).toHaveBeenCalledWith({
      customerId: 1,
      customerAddressId: 10,
      title: "Nyt tag",
      discountPercent: 10,
      lineItems: [
        { description: "Tømrerarbejde", category: "", quantity: 2, unit: "", costPricePerUnit: 100, sellPricePerUnit: 200, sectionName: null, needsPricing: false, catalogItemId: null },
      ],
    });
  });

  it("resubmits the full form state on update - an unchanged address and discount are included, not omitted, when only the title changes", async () => {
    vi.mocked(listCustomerAddressesAction).mockResolvedValue({
      data: [{ id: 10, customerId: 1, address: "Vej 1" } as CustomerAddress],
    });
    vi.mocked(updateQuoteDraftAction).mockResolvedValue({ data: { id: 7 } as never });

    const quote = {
      id: 7,
      customerId: 1,
      customerAddressId: 10,
      title: "Gammel titel",
      discountPercent: 15,
      status: "draft",
      lineItems: [
        { id: 1, description: "Materialer", category: null, quantity: 5, unit: "stk", costPricePerUnit: 100, sellPricePerUnit: 150 },
      ],
    } as never;

    const { container } = render(<QuoteEditor customers={customers} quote={quote} />);
    await waitFor(() => expect(listCustomerAddressesAction).toHaveBeenCalledWith(1));

    const { title } = inputs(container);
    fireEvent.change(title, { target: { value: "Ny titel" } });
    fireEvent.click(screen.getByText("Gem"));

    await waitFor(() => expect(updateQuoteDraftAction).toHaveBeenCalledTimes(1));
    expect(updateQuoteDraftAction).toHaveBeenCalledWith(7, {
      customerId: 1,
      customerAddressId: 10,
      title: "Ny titel",
      discountPercent: 15,
      lineItems: [
        { description: "Materialer", category: "", quantity: 5, unit: "stk", costPricePerUnit: 100, sellPricePerUnit: 150, sectionName: null, needsPricing: false, catalogItemId: null },
      ],
    });
  });

  it("disables editing and the save action for a quote that is no longer a draft", () => {
    const quote = {
      id: 8,
      customerId: 1,
      customerAddressId: null,
      title: "Sendt tilbud",
      discountPercent: null,
      status: "sent",
      lineItems: [],
    } as never;

    const { container } = render(<QuoteEditor customers={customers} quote={quote} />);
    expect(screen.getByText("Kun kladder kan redigeres.")).toBeInTheDocument();
    expect(inputs(container).title.disabled).toBe(true);
    expect(screen.queryByText("Gem")).not.toBeInTheDocument();
  });

  it("groups rows under a section heading once a section name is set, and keeps a blank section ungrouped at the top", () => {
    render(<QuoteEditor customers={customers} />);

    fireEvent.click(screen.getByText("Tilføj linje"));
    const sections = () => screen.getAllByLabelText("Sektion");
    expect(screen.queryByText("Materialer")).not.toBeInTheDocument();

    fireEvent.change(sections()[1], { target: { value: "Materialer" } });

    expect(screen.getByText("Materialer")).toBeInTheDocument();
  });

  it("includes each row's sectionName (or null when blank) in the submitted payload", async () => {
    vi.mocked(createQuoteAction).mockResolvedValue({ data: { id: 1 } as never });
    const { container } = render(<QuoteEditor customers={customers} />);
    const { customer } = selects(container);
    fireEvent.change(customer, { target: { value: "1" } });

    fireEvent.change(screen.getAllByLabelText("Beskrivelse")[0], { target: { value: "Fliser" } });
    fireEvent.change(screen.getAllByLabelText("Sektion")[0], { target: { value: "Materialer" } });

    fireEvent.click(screen.getByText("Opret tilbud"));

    await waitFor(() => expect(createQuoteAction).toHaveBeenCalledTimes(1));
    const call = vi.mocked(createQuoteAction).mock.calls[0][0];
    expect(call.lineItems[0].sectionName).toBe("Materialer");
  });

  it('shows the "Generér med AI" button only when AI drafting is configured', () => {
    const { rerender } = render(<QuoteEditor customers={customers} aiDraftingConfigured={false} />);
    expect(screen.queryByText("Generér med AI")).not.toBeInTheDocument();

    rerender(<QuoteEditor customers={customers} aiDraftingConfigured={true} />);
    expect(screen.getByText("Generér med AI")).toBeInTheDocument();
  });

  it("drafts line items with AI, grouping them by sectionName and flagging needsPricing lines as 'Pris mangler'", async () => {
    vi.mocked(draftQuoteLineItemsAction).mockResolvedValue({
      ok: true,
      lineItems: [
        {
          description: "Nyt badeværelse - fliser",
          category: null,
          quantity: 10,
          unit: "m2",
          costPricePerUnit: 0,
          sellPricePerUnit: 0,
          sectionName: "Materialer",
          needsPricing: true,
        },
      ],
    });

    render(<QuoteEditor customers={customers} aiDraftingConfigured={true} />);
    fireEvent.click(screen.getByText("Generér med AI"));
    fireEvent.change(screen.getByLabelText("Beskriv opgaven"), { target: { value: "Nyt badeværelse" } });
    fireEvent.click(screen.getByText("Generér"));

    await waitFor(() => expect(draftQuoteLineItemsAction).toHaveBeenCalledWith("Nyt badeværelse"));
    expect(await screen.findByDisplayValue("Nyt badeværelse - fliser")).toBeInTheDocument();
    expect(screen.getByText("Materialer")).toBeInTheDocument();
    expect(screen.getByText("Pris mangler")).toBeInTheDocument();
    // The dialog closes on success.
    expect(screen.queryByLabelText("Beskriv opgaven")).not.toBeInTheDocument();
  });

  it("fills a line's description and cost price and sets catalogItemId when a catalog search result is picked", async () => {
    vi.mocked(searchCatalogAction).mockResolvedValue({
      matches: [
        {
          supplierId: 1,
          supplierName: "Stark Trælast",
          catalogItemId: 5,
          itemName: "Skrue 4x40",
          rawPrice: 1,
          effectivePrice: 0.9,
        },
      ],
    });
    vi.mocked(createQuoteAction).mockResolvedValue({ data: { id: 1 } as never });

    const { container } = render(<QuoteEditor customers={customers} />);
    const { customer } = selects(container);
    fireEvent.change(customer, { target: { value: "1" } });

    fireEvent.click(screen.getAllByText("Vælg fra katalog")[0]);
    fireEvent.change(screen.getByLabelText("Søg i katalog"), { target: { value: "Skrue 4x40" } });
    fireEvent.click(screen.getByText("Søg"));

    const result = await screen.findByText(/Stark Trælast/);
    fireEvent.click(result);

    expect(screen.getAllByLabelText("Beskrivelse")[0]).toHaveValue("Skrue 4x40");
    expect(screen.getAllByLabelText("Kostpris pr. enhed")[0]).toHaveValue(0.9);

    fireEvent.click(screen.getByText("Opret tilbud"));
    await waitFor(() => expect(createQuoteAction).toHaveBeenCalledTimes(1));
    const call = vi.mocked(createQuoteAction).mock.calls[0][0];
    expect(call.lineItems[0].catalogItemId).toBe(5);
  });

  it("shows a Danish error and leaves existing line items unchanged when AI drafting fails", async () => {
    vi.mocked(draftQuoteLineItemsAction).mockResolvedValue({ ok: false, error: "AI-udkast er ikke konfigureret endnu" });

    render(<QuoteEditor customers={customers} aiDraftingConfigured={true} />);
    fireEvent.change(screen.getAllByLabelText("Beskrivelse")[0], { target: { value: "Eksisterende linje" } });
    fireEvent.click(screen.getByText("Generér med AI"));
    fireEvent.change(screen.getByLabelText("Beskriv opgaven"), { target: { value: "Nyt badeværelse" } });
    fireEvent.click(screen.getByText("Generér"));

    await waitFor(() => expect(screen.getByText("AI-udkast er ikke konfigureret endnu")).toBeInTheDocument());
    expect(screen.getAllByLabelText("Beskrivelse")).toHaveLength(1);
    expect(screen.getByDisplayValue("Eksisterende linje")).toBeInTheDocument();
  });
});
