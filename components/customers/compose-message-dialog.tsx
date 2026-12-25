"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import type { CommunicationLogItem } from "./communication-log";

export function ComposeMessageDialog({
  mode,
  customerId,
  defaultTo,
  onSend,
  onClose,
  onSent,
}: {
  mode: "email" | "sms";
  customerId: number;
  defaultTo: string;
  onSend: (
    customerId: number,
    data: { to: string; subject: string; body: string }
  ) => Promise<{ data?: CommunicationLogItem; error?: string }>;
  onClose: () => void;
  onSent: (created: CommunicationLogItem) => void;
}) {
  const [to, setTo] = useState(defaultTo);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [pending, setPending] = useState(false);
  const { showToast } = useToast();

  async function handleSend() {
    setPending(true);
    try {
      const result = await onSend(customerId, {
        to,
        subject: mode === "email" ? subject : "",
        body,
      });
      if (result.error) {
        showToast(result.error, "error");
      } else if (result.data) {
        onSent(result.data);
        onClose();
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
      <div className="bg-surface-container-lowest rounded-xl p-container-padding w-full max-w-md space-y-4">
        <h3 className="font-headline-md text-headline-md text-on-surface">
          {mode === "email" ? "Send e-mail" : "Send SMS"}
        </h3>
        <div className="space-y-4">
          <div>
            <label className="block font-label-md text-label-md text-on-surface-variant mb-1">
              {mode === "email" ? "Til (e-mail)" : "Til (telefon)"}
            </label>
            <Input value={to} onChange={(e) => setTo(e.target.value)} type={mode === "email" ? "email" : "tel"} />
          </div>
          {mode === "email" && (
            <div>
              <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Emne</label>
              <Input value={subject} onChange={(e) => setSubject(e.target.value)} />
            </div>
          )}
          <div>
            <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Besked</label>
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={4}
              className="w-full bg-surface border border-outline-variant rounded-lg px-3 py-2 font-body-md text-body-md text-on-surface focus:outline-none focus:border-primary"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              Annuller
            </Button>
            <Button type="button" onClick={handleSend} disabled={pending || !to.trim() || !body.trim()}>
              {pending ? "Sender…" : "Send"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
