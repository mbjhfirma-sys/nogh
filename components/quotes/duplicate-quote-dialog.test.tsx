import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { DuplicateQuoteDialog } from "./duplicate-quote-dialog";
import { listCustomerAddressesAction } from "@/app/(owner)/projekter/actions";
import { duplicateQuoteAction } from "@/app/(owner)/tilbud/actions";
import type { Customer, CustomerAddress } from "@/lib/data/customers";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock("@/app/(owner)/projekter/actions", () => ({ listCustomerAddressesAction: vi.fn() }));
vi.mock("@/app/(owner)/tilbud/actions", () => ({ duplicateQuoteAction: vi.fn() }));

const customers: Customer[] = [
  { id: 1, name: "Kunde A" } as Customer,
  { id: 2, name: "Kunde B" } as Customer,
];

beforeEach(() => {
  push.mockReset();
  vi.mocked(listCustomerAddressesAction).mockReset().mockResolvedValue({ data: [] });
  vi.mocked(duplicateQuoteAction).mockReset();
});

describe("DuplicateQuoteDialog", () => {
  it("picks a customer and address, submits duplicateQuoteAction with the right ids, and navigates to the new quote", async () => {
    vi.mocked(listCustomerAddressesAction).mockResolvedValue({
      data: [{ id: 10, customerId: 2, address: "Vej 1" } as CustomerAddress],
    });
    vi.mocked(duplicateQuoteAction).mockResolvedValue({ data: { id: 99 } as never });

    const { container } = render(<DuplicateQuoteDialog quoteId={7} customers={customers} />);
    fireEvent.click(screen.getByText("Kopiér tilbud"));

    const customerSelect = container.querySelector<HTMLSelectElement>('select[name="customerId"]')!;
    fireEvent.change(customerSelect, { target: { value: "2" } });
    await waitFor(() => expect(listCustomerAddressesAction).toHaveBeenCalledWith(2));

    const addressSelect = container.querySelector<HTMLSelectElement>('select[name="customerAddressId"]')!;
    await waitFor(() => expect(addressSelect.disabled).toBe(false));
    fireEvent.change(addressSelect, { target: { value: "10" } });

    fireEvent.click(screen.getByText("Kopiér"));

    await waitFor(() => expect(duplicateQuoteAction).toHaveBeenCalledWith(7, 2, 10));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/tilbud/99"));
  });

  it("requires a customer before submitting", async () => {
    const { container } = render(<DuplicateQuoteDialog quoteId={7} customers={customers} />);
    fireEvent.click(screen.getByText("Kopiér tilbud"));
    fireEvent.click(screen.getByText("Kopiér"));

    expect(screen.getByText("Kunde er påkrævet")).toBeInTheDocument();
    expect(duplicateQuoteAction).not.toHaveBeenCalled();
    expect(container).toBeInTheDocument();
  });
});
