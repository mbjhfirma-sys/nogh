"use client";

import { useState, useTransition } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/components/ui/toast";
import { formatRelativeCopenhagen } from "@/lib/time";
import { ComposeMessageDialog } from "./compose-message-dialog";

export interface CommunicationLogItem {
  id: number;
  channel: "email" | "sms" | "manual";
  subject: string | null;
  body: string;
  status: "sent" | "delivered" | "bounced" | "failed" | "logged";
  createdAt: Date;
}

const STATUS_LABELS: Record<CommunicationLogItem["status"], string> = {
  sent: "Sendt",
  delivered: "Leveret",
  bounced: "Afvist",
  failed: "Fejlet",
  logged: "Logget",
};

const STATUS_BADGE_VARIANTS: Record<CommunicationLogItem["status"], "primary" | "success" | "error" | "neutral"> = {
  sent: "primary",
  delivered: "success",
  bounced: "error",
  failed: "error",
  logged: "neutral",
};

const CHANNEL_LABELS: Record<CommunicationLogItem["channel"], string> = {
  email: "E-mail",
  sms: "SMS",
  manual: "Manuel",
};

export function CommunicationLog({
  customerId,
  initialCommunications,
  customerEmail,
  customerPhone,
  onLogManual,
  onSendEmail,
  onSendSms,
}: {
  customerId: number;
  initialCommunications: CommunicationLogItem[];
  customerEmail: string | null;
  customerPhone: string | null;
  onLogManual: (customerId: number, data: { subject?: string; body: string }) => Promise<{ data?: CommunicationLogItem; error?: string }>;
  onSendEmail: (
    customerId: number,
    data: { to: string; subject: string; body: string }
  ) => Promise<{ data?: CommunicationLogItem; error?: string }>;
  onSendSms: (
    customerId: number,
    data: { to: string; body: string }
  ) => Promise<{ data?: CommunicationLogItem; error?: string }>;
}) {
  const [communications, setCommunications] = useState(initialCommunications);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [composeMode, setComposeMode] = useState<"email" | "sms" | null>(null);
  const [, startTransition] = useTransition();
  const { showToast } = useToast();

  function handleLogManual() {
    if (!body.trim()) return;
    const text = body.trim();
    const subjectText = subject.trim();
    setSubject("");
    setBody("");
    startTransition(async () => {
      const result = await onLogManual(customerId, { subject: subjectText || undefined, body: text });
      if (result.error) {
        showToast(result.error, "error");
      } else if (result.data) {
        setCommunications((prev) => [result.data!, ...prev]);
      }
    });
  }

  return (
    <div className="space-y-gutter">
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={() => setComposeMode("sms")} disabled={!customerPhone}>
          Send SMS
        </Button>
        <Button variant="secondary" onClick={() => setComposeMode("email")} disabled={!customerEmail}>
          Send e-mail
        </Button>
      </div>

      <div className="space-y-2 bg-surface-container-lowest rounded-xl border border-surface-variant p-4">
        <Input placeholder="Emne (valgfrit)" value={subject} onChange={(e) => setSubject(e.target.value)} />
        <div className="flex gap-2">
          <Input placeholder="Log en besked..." value={body} onChange={(e) => setBody(e.target.value)} />
          <Button type="button" onClick={handleLogManual}>
            Log besked
          </Button>
        </div>
      </div>

      {communications.length === 0 ? (
        <p className="font-body-md text-body-md text-on-surface-variant">Ingen beskeder endnu.</p>
      ) : (
        <div className="space-y-3">
          {communications.map((comm) => (
            <div key={comm.id} className="bg-surface-container-lowest rounded-xl border border-surface-variant p-4">
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-2">
                  <span className="font-label-md text-label-md text-on-surface-variant">
                    {CHANNEL_LABELS[comm.channel]}
                  </span>
                  <Badge variant={STATUS_BADGE_VARIANTS[comm.status]}>{STATUS_LABELS[comm.status]}</Badge>
                </div>
                <span className="font-label-md text-label-md text-on-surface-variant">
                  {formatRelativeCopenhagen(comm.createdAt)}
                </span>
              </div>
              {comm.subject && <p className="font-title-md text-title-md text-on-surface mb-1">{comm.subject}</p>}
              <p className="font-body-md text-body-md text-on-surface">{comm.body}</p>
            </div>
          ))}
        </div>
      )}

      {composeMode && (
        <ComposeMessageDialog
          mode={composeMode}
          customerId={customerId}
          defaultTo={composeMode === "email" ? (customerEmail ?? "") : (customerPhone ?? "")}
          onSend={
            composeMode === "email"
              ? onSendEmail
              : (cid: number, data: { to: string; subject: string; body: string }) =>
                  onSendSms(cid, { to: data.to, body: data.body })
          }
          onClose={() => setComposeMode(null)}
          onSent={(created) => setCommunications((prev) => [created, ...prev])}
        />
      )}
    </div>
  );
}
