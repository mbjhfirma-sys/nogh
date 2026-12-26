"use client";

import { useRef, useState, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { uploadSupplierInvoiceAction } from "@/app/(owner)/materialer/invoice-actions";

export function InvoiceUploadDialog() {
  const [pending, setPending] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const { showToast } = useToast();

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setPending(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const result = await uploadSupplierInvoiceAction(formData);
      if (result.error) {
        showToast(result.error, "error");
        return;
      }
      showToast("Faktura uploadet og under behandling");
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  return (
    <div>
      <Button type="button" onClick={() => fileInputRef.current?.click()} disabled={pending}>
        {pending ? "Behandler…" : "Upload faktura"}
      </Button>
      <input ref={fileInputRef} type="file" accept="application/pdf" className="hidden" onChange={handleFileChange} />
    </div>
  );
}
