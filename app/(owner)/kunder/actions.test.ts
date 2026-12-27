import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/realtime", () => ({ notifyChange: vi.fn() }));
vi.mock("@/lib/data/session", () => ({
  requireOwnerSession: vi.fn().mockResolvedValue({ user: { id: 1, role: "owner", organizationId: 1 } }),
}));
vi.mock("@/lib/data/customers", () => ({
  createCustomer: vi.fn(),
  updateCustomer: vi.fn(),
  createCustomerContact: vi.fn(),
  updateCustomerContact: vi.fn(),
  createCustomerAddress: vi.fn(),
  updateCustomerAddress: vi.fn(),
}));
vi.mock("@/lib/data/customer-notes", () => ({ createCustomerNote: vi.fn() }));
vi.mock("@/lib/data/customer-communications", () => ({
  logManualCommunication: vi.fn(),
  sendEmailToCustomer: vi.fn(),
  sendSmsToCustomer: vi.fn(),
}));
vi.mock("@/lib/customer-import", () => ({ importCustomersFromExcel: vi.fn() }));

import { updateCustomerAction, updateContactAction, updateAddressAction } from "./actions";
import { updateCustomer, updateCustomerContact, updateCustomerAddress } from "@/lib/data/customers";

function formDataFrom(values: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [key, value] of Object.entries(values)) fd.set(key, value);
  return fd;
}

beforeEach(() => {
  vi.mocked(updateCustomer).mockReset();
  vi.mocked(updateCustomerContact).mockReset();
  vi.mocked(updateCustomerAddress).mockReset();
});

describe("updateCustomerAction", () => {
  it("passes a blanked field on as null", async () => {
    expect(await updateCustomerAction(3, formDataFrom({ type: "private", name: "Bo", phone: "" }))).toEqual({});
    expect(updateCustomer).toHaveBeenCalledWith(expect.anything(), 3, expect.objectContaining({ phone: null }));
  });
});

describe("updateContactAction", () => {
  it("saves trimmed values, clears blank ones, and reads an unticked checkbox as false", async () => {
    const result = await updateContactAction(3, 4, formDataFrom({ name: " Bo ", title: "", email: "bo@b.dk", phone: " " }));
    expect(result).toEqual({});
    expect(updateCustomerContact).toHaveBeenCalledWith(expect.anything(), 4, {
      name: "Bo",
      title: null,
      email: "bo@b.dk",
      phone: null,
      isPrimary: false,
    });
  });

  it("rejects a blank name, and returns a failed update's error", async () => {
    expect((await updateContactAction(3, 4, formDataFrom({ name: " " }))).error).toBe("Navn er påkrævet");
    expect(updateCustomerContact).not.toHaveBeenCalled();
    vi.mocked(updateCustomerContact).mockRejectedValue(new Error("Customer not found"));
    expect((await updateContactAction(3, 4, formDataFrom({ name: "Bo" }))).error).toBe("Customer not found");
  });
});

describe("updateAddressAction", () => {
  it("saves trimmed values and clears blank ones", async () => {
    const result = await updateAddressAction(3, 9, formDataFrom({ address: " Vej 1 ", label: "", ean: "", isBilling: "on" }));
    expect(result).toEqual({});
    expect(updateCustomerAddress).toHaveBeenCalledWith(expect.anything(), 9, {
      address: "Vej 1",
      label: null,
      ean: null,
      isBilling: true,
      latitude: null,
      longitude: null,
    });
  });

  it("saves parsed latitude/longitude when provided", async () => {
    const result = await updateAddressAction(
      3,
      9,
      formDataFrom({ address: "Vej 1", latitude: "55.6761", longitude: "12.5683" })
    );
    expect(result).toEqual({});
    expect(updateCustomerAddress).toHaveBeenCalledWith(
      expect.anything(),
      9,
      expect.objectContaining({ latitude: 55.6761, longitude: 12.5683 })
    );
  });

  it("rejects a blank address", async () => {
    expect((await updateAddressAction(3, 9, formDataFrom({ address: "" }))).error).toBe("Adresse er påkrævet");
    expect(updateCustomerAddress).not.toHaveBeenCalled();
  });
});
