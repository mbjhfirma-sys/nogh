import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { EditProjectDialog } from "./edit-project-dialog";
import { listCustomerAddressesAction, updateProjectAction } from "@/app/(owner)/projekter/actions";
import type { Customer, CustomerAddress } from "@/lib/data/customers";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock("@/app/(owner)/projekter/actions", () => ({
  updateProjectAction: vi.fn(),
  listCustomerAddressesAction: vi.fn(),
}));

const customer = (id: number, name: string) => ({ id, name }) as Customer;
const address = (id: number, customerId: number) => ({ id, customerId, address: `Vej ${id}` }) as CustomerAddress;

function openDialog() {
  const { container } = render(
    <EditProjectDialog
      projectId={1}
      name="Projekt"
      address="Vej 1"
      description={null}
      startDate={null}
      endDate={null}
      customers={[customer(1, "Kunde A"), customer(2, "Kunde B")]}
      customerId={1}
      customerAddressId={10}
    />
  );
  fireEvent.click(screen.getByText("Rediger"));
  const select = (name: string) => container.querySelector<HTMLSelectElement>(`select[name="${name}"]`)!;
  return { customerSelect: () => select("customerId"), addressSelect: () => select("customerAddressId") };
}

beforeEach(() => {
  vi.mocked(listCustomerAddressesAction)
    .mockReset()
    .mockImplementation(async (id) => ({ data: [address(id * 10, id)] }));
});

describe("EditProjectDialog", () => {
  it("forgets a changed customer when the dialog is cancelled", async () => {
    const { customerSelect, addressSelect } = openDialog();
    await waitFor(() => expect(addressSelect().value).toBe("10"));

    fireEvent.change(customerSelect(), { target: { value: "2" } });
    await waitFor(() => expect(addressSelect().disabled).toBe(false));
    fireEvent.click(screen.getByText("Annuller"));
    fireEvent.click(screen.getByText("Rediger"));

    expect(customerSelect().value).toBe("1");
    await waitFor(() => expect(addressSelect().value).toBe("10"));
  });

  it("keeps the address select disabled when its addresses can't be loaded, so saving can't clear the link", async () => {
    vi.mocked(listCustomerAddressesAction).mockResolvedValue({ error: "Kunne ikke hente adresser" });
    const { addressSelect } = openDialog();
    await screen.findByText("Kunne ikke hente adresser");
    expect(addressSelect().disabled).toBe(true);
  });

  it("ignores a slow response for a customer that is no longer selected", async () => {
    const { customerSelect, addressSelect } = openDialog();
    await waitFor(() => expect(addressSelect().value).toBe("10"));

    let resolveB!: (result: { data: CustomerAddress[] }) => void;
    vi.mocked(listCustomerAddressesAction).mockImplementationOnce(() => new Promise((resolve) => (resolveB = resolve)));
    fireEvent.change(customerSelect(), { target: { value: "2" } });
    fireEvent.change(customerSelect(), { target: { value: "1" } });
    await waitFor(() => expect(addressSelect().value).toBe("10"));
    resolveB({ data: [address(20, 2)] });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(addressSelect().value).toBe("10");
    expect(screen.queryByText("Vej 20")).not.toBeInTheDocument();
  });

  it("still submits the chosen customer and address when saving again after an error", async () => {
    vi.mocked(updateProjectAction).mockReset().mockResolvedValue({ error: "Fejl" });
    const { customerSelect, addressSelect } = openDialog();
    await waitFor(() => expect(addressSelect().value).toBe("10"));
    fireEvent.change(customerSelect(), { target: { value: "2" } });
    await screen.findByText("Vej 20");
    fireEvent.change(addressSelect(), { target: { value: "20" } });

    for (const attempt of [1, 2]) {
      fireEvent.click(screen.getByText("Gem"));
      await waitFor(() => expect(updateProjectAction).toHaveBeenCalledTimes(attempt));
      await screen.findByText("Fejl");
      await new Promise((resolve) => setTimeout(resolve, 20));
      const formData = vi.mocked(updateProjectAction).mock.calls[attempt - 1][1];
      expect([formData.get("customerId"), formData.get("customerAddressId")]).toEqual(["2", "20"]);
    }
  });
});
