import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { CustomerRoster } from "./customer-roster";
import type { CustomerListItem } from "./customer-card";

vi.mock("@/app/(owner)/kunder/actions", () => ({
  createCustomerAction: vi.fn(),
  lookupCvrAction: vi.fn(),
}));

vi.mock("@/components/ui/toast", () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));

const customers: CustomerListItem[] = [
  { id: 1, name: "Hansen Tømrer ApS", type: "business", cvr: "12345678", phone: "20304050" },
  { id: 2, name: "Mette Nielsen", type: "private", cvr: null, phone: "40506070" },
];

describe("CustomerRoster", () => {
  it("renders a customer's name, type badge and CVR", () => {
    render(<CustomerRoster customers={customers} />);
    expect(screen.getByText("Hansen Tømrer ApS")).toBeInTheDocument();
    expect(screen.getByText("Erhverv")).toBeInTheDocument();
    expect(screen.getByText("CVR 12345678")).toBeInTheDocument();
  });

  it("renders a private customer's type badge without a CVR", () => {
    render(<CustomerRoster customers={customers} />);
    expect(screen.getByText("Mette Nielsen")).toBeInTheDocument();
    expect(screen.getByText("Privat")).toBeInTheDocument();
  });

  it("filters customers by name", () => {
    render(<CustomerRoster customers={customers} />);
    fireEvent.change(screen.getByPlaceholderText("Søg kunde"), { target: { value: "Mette" } });
    expect(screen.getByText("Mette Nielsen")).toBeInTheDocument();
    expect(screen.queryByText("Hansen Tømrer ApS")).not.toBeInTheDocument();
  });
});
