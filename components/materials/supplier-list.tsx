"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { deleteSupplierAction } from "@/app/(owner)/materialer/actions";
import { SupplierFormDialog } from "./supplier-form-dialog";

interface Supplier {
  id: number;
  name: string;
  contactEmail: string | null;
  contactPhone: string | null;
  discountPercent: number;
  notes: string | null;
}

export function SupplierList({ suppliers }: { suppliers: Supplier[] }) {
  const [dialogState, setDialogState] = useState<"closed" | "new" | Supplier>("closed");
  const [isPending, startTransition] = useTransition();
  const router = useRouter();
  const { showToast } = useToast();

  function handleDelete(supplier: Supplier) {
    startTransition(async () => {
      const result = await deleteSupplierAction(supplier.id);
      if (result.error) {
        showToast(result.error, "error");
      } else {
        showToast("Leverandør slettet");
        router.refresh();
      }
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button type="button" onClick={() => setDialogState("new")}>
          Ny leverandør
        </Button>
      </div>

      {suppliers.length === 0 ? (
        <p className="font-body-md text-body-md text-on-surface-variant">Ingen leverandører endnu.</p>
      ) : (
        <div className="bg-surface-container-lowest rounded-xl border border-surface-variant divide-y divide-surface-variant">
          {suppliers.map((supplier) => (
            <div key={supplier.id} className="flex items-center gap-3 p-4">
              <div className="flex-1 min-w-0">
                <p className="font-body-md text-body-md text-on-surface font-medium">{supplier.name}</p>
                <p className="font-label-md text-label-md text-on-surface-variant">
                  {[supplier.contactEmail, supplier.contactPhone, supplier.discountPercent > 0 ? `${supplier.discountPercent}% rabat` : null]
                    .filter(Boolean)
                    .join(" · ") || "Ingen detaljer"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDialogState(supplier)}
                aria-label={`Rediger ${supplier.name}`}
                className="p-2 rounded-lg text-on-surface-variant hover:bg-surface-container transition-colors"
              >
                <span className="material-symbols-outlined text-[18px]">edit</span>
              </button>
              <button
                type="button"
                disabled={isPending}
                onClick={() => handleDelete(supplier)}
                aria-label={`Slet ${supplier.name}`}
                className="p-2 rounded-lg text-error hover:bg-error-container disabled:opacity-50 transition-colors"
              >
                <span className="material-symbols-outlined text-[18px]">delete</span>
              </button>
            </div>
          ))}
        </div>
      )}

      {dialogState !== "closed" && (
        <SupplierFormDialog
          supplier={dialogState === "new" ? undefined : dialogState}
          onClose={() => setDialogState("closed")}
        />
      )}
    </div>
  );
}
