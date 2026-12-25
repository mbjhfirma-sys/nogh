import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { ContactList } from "./contact-list";
import { AddressList } from "./address-list";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const input = (container: HTMLElement, name: string) => container.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;

describe("ContactList", () => {
  const contact = { id: 4, name: "Bo", title: "Chef", email: "bo@b.dk", phone: null, isPrimary: true };

  it("edits an existing contact, prefilled with its current values", async () => {
    const onAdd = vi.fn();
    const onEdit = vi.fn().mockResolvedValue({});
    const { container } = render(<ContactList customerId={1} contacts={[contact]} onAdd={onAdd} onEdit={onEdit} />);
    fireEvent.click(screen.getByText("Rediger"));
    expect(input(container, "name").value).toBe("Bo");
    expect(input(container, "isPrimary").checked).toBe(true);
    fireEvent.change(input(container, "name"), { target: { value: "Bo Hansen" } });
    fireEvent.click(screen.getByText("Gem"));

    await waitFor(() => expect(onEdit).toHaveBeenCalledWith(1, 4, expect.any(FormData)));
    expect(onEdit.mock.calls[0][2].get("name")).toBe("Bo Hansen");
    expect(onAdd).not.toHaveBeenCalled();
  });

  it("opens an empty form for a new contact after an edit was cancelled", () => {
    const { container } = render(<ContactList customerId={1} contacts={[contact]} onAdd={vi.fn()} onEdit={vi.fn()} />);
    fireEvent.click(screen.getByText("Rediger"));
    fireEvent.click(screen.getByText("Annuller"));
    fireEvent.click(screen.getByText("Tilføj kontakt"));
    expect(input(container, "name").value).toBe("");
  });
});

describe("AddressList", () => {
  const address = { id: 9, label: "Lager", address: "Vej 1", isBilling: false, ean: "579" };

  it("edits an existing address without nesting the button inside the address link", async () => {
    const onEdit = vi.fn().mockResolvedValue({});
    const { container } = render(<AddressList customerId={1} addresses={[address]} onAdd={vi.fn()} onEdit={onEdit} />);
    expect(screen.getByText("Rediger").closest("a")).toBeNull();
    expect(screen.getByText("Vej 1").closest("a")).toHaveAttribute("href", "/kunder/1/adresser/9");

    fireEvent.click(screen.getByText("Rediger"));
    expect(input(container, "ean").value).toBe("579");
    fireEvent.change(input(container, "ean"), { target: { value: "" } });
    fireEvent.click(screen.getByText("Gem"));
    await waitFor(() => expect(onEdit).toHaveBeenCalledWith(1, 9, expect.any(FormData)));
    expect(onEdit.mock.calls[0][2].get("ean")).toBe("");
  });
});
