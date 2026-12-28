"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { useToast } from "@/components/ui/toast";
import { formatCopenhagenDayLabel } from "@/lib/time";
import { NewInquiryDialog } from "./new-inquiry-dialog";
import { ImportInquiriesDialog } from "./import-inquiries-dialog";
import {
  sendInquiryFollowUpAction,
  updateInquiryStatusAction,
  convertInquiryToQuoteAction,
  linkInquiryToCustomerAction,
} from "@/app/(owner)/henvendelser/actions";
import type { CustomerInquiry } from "@/lib/data/customer-inquiries";
import type { Customer } from "@/lib/data/customers";

type StatusFilter = "all" | CustomerInquiry["status"];

const STATUS_LABELS: Record<CustomerInquiry["status"], string> = {
  new: "Ny",
  contacted: "Kontaktet",
  quoted: "Tilbud sendt",
  converted: "Konverteret",
  closed: "Lukket",
};

const STATUS_ORDER: CustomerInquiry["status"][] = ["new", "contacted", "quoted", "converted", "closed"];

const STATUS_BADGE_VARIANT: Record<CustomerInquiry["status"], "primary" | "neutral" | "success"> = {
  new: "primary",
  contacted: "neutral",
  quoted: "neutral",
  converted: "success",
  closed: "neutral",
};

const PRIORITY_LABELS: Record<"low" | "medium" | "high", string> = {
  low: "Lav",
  medium: "Mellem",
  high: "Høj",
};

export function InquiryList({
  inquiries,
  overdueInquiryIds,
  customers,
}: {
  inquiries: CustomerInquiry[];
  overdueInquiryIds: number[];
  customers: Customer[];
}) {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [composerInquiryId, setComposerInquiryId] = useState<number | null>(null);
  const [pendingInquiryId, setPendingInquiryId] = useState<number | null>(null);
  const [pickedCustomerByInquiry, setPickedCustomerByInquiry] = useState<Record<number, string>>({});
  const { showToast } = useToast();
  const router = useRouter();

  async function handleStatusChange(inquiryId: number, status: "closed" | "contacted") {
    setPendingInquiryId(inquiryId);
    try {
      const result = await updateInquiryStatusAction(inquiryId, status);
      if (result.error) {
        showToast(result.error, "error");
      } else {
        setComposerInquiryId((current) => (current === inquiryId ? null : current));
        showToast(status === "closed" ? "Henvendelse markeret som lukket" : "Henvendelse genåbnet");
      }
    } finally {
      setPendingInquiryId(null);
    }
  }

  async function handleConvert(inquiry: CustomerInquiry) {
    setPendingInquiryId(inquiry.id);
    try {
      if (inquiry.customerId === null) {
        const pickedId = pickedCustomerByInquiry[inquiry.id];
        if (!pickedId) return;
        const linkResult = await linkInquiryToCustomerAction(inquiry.id, Number(pickedId));
        if (linkResult.error) {
          showToast(linkResult.error, "error");
          return;
        }
      }
      const result = await convertInquiryToQuoteAction(inquiry.id);
      if (result.error) {
        showToast(result.error, "error");
        return;
      }
      router.push(`/tilbud/${result.quoteId}`);
    } finally {
      setPendingInquiryId(null);
    }
  }

  const overdueSet = useMemo(() => new Set(overdueInquiryIds), [overdueInquiryIds]);
  const customerById = useMemo(() => new Map(customers.map((c) => [c.id, c])), [customers]);

  const filtered = statusFilter === "all" ? inquiries : inquiries.filter((i) => i.status === statusFilter);
  const groups =
    statusFilter === "all"
      ? STATUS_ORDER.map((status) => ({ status, items: filtered.filter((i) => i.status === status) })).filter(
          (g) => g.items.length > 0
        )
      : [{ status: statusFilter, items: filtered }];

  return (
    <div className="space-y-gutter">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-headline-lg text-headline-lg text-on-surface">Henvendelser</h2>
          <p className="font-body-md text-body-md text-on-surface-variant mt-1">
            {inquiries.length} henvendelse{inquiries.length === 1 ? "" : "r"}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <ImportInquiriesDialog />
          <NewInquiryDialog customers={customers} />
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setStatusFilter("all")}
          className={`px-3 py-1.5 rounded-full font-label-md text-label-md transition-colors ${
            statusFilter === "all" ? "bg-primary text-on-primary" : "bg-surface-container text-on-surface-variant"
          }`}
        >
          Alle
        </button>
        {STATUS_ORDER.map((status) => (
          <button
            key={status}
            type="button"
            onClick={() => setStatusFilter(status)}
            className={`px-3 py-1.5 rounded-full font-label-md text-label-md transition-colors ${
              statusFilter === status ? "bg-primary text-on-primary" : "bg-surface-container text-on-surface-variant"
            }`}
          >
            {STATUS_LABELS[status]}
          </button>
        ))}
      </div>

      {inquiries.length === 0 ? (
        <p className="font-body-md text-body-md text-on-surface-variant">Ingen henvendelser fundet.</p>
      ) : (
        <div className="space-y-6">
          {groups.map((group) => (
            <div key={group.status} className="space-y-3">
              {statusFilter === "all" && (
                <h3 className="font-title-lg text-title-lg text-on-surface">
                  {STATUS_LABELS[group.status]} ({group.items.length})
                </h3>
              )}
              <div className="space-y-3">
                {group.items.map((inquiry) => {
                  const isOverdue = overdueSet.has(inquiry.id);
                  const linkedCustomer = inquiry.customerId !== null ? customerById.get(inquiry.customerId) : undefined;
                  const canFollowUp = inquiry.status !== "closed" && inquiry.status !== "converted";

                  return (
                    <Card
                      key={inquiry.id}
                      className={`p-[18px] space-y-3 ${isOverdue ? "border-error/60 bg-error-container/20" : ""}`}
                    >
                      <div className="flex justify-between items-start gap-3">
                        <div>
                          <h4 className="font-title-lg text-title-lg text-on-surface">{inquiry.subject}</h4>
                          <p className="font-body-md text-[12px] text-on-surface-variant mt-1">
                            {linkedCustomer ? linkedCustomer.name : inquiry.contactName ?? "Ingen kontaktperson"}
                            {inquiry.contactEmail ? ` · ${inquiry.contactEmail}` : ""}
                            {inquiry.contactPhone ? ` · ${inquiry.contactPhone}` : ""}
                          </p>
                        </div>
                        <div className="flex flex-col items-end gap-1 shrink-0">
                          <Badge variant={STATUS_BADGE_VARIANT[inquiry.status]}>{STATUS_LABELS[inquiry.status]}</Badge>
                          {isOverdue && <Badge variant="error">Opfølgning overskredet</Badge>}
                          {inquiry.convertedQuoteId !== null && (
                            <Link
                              href={`/tilbud/${inquiry.convertedQuoteId}`}
                              className="font-label-md text-label-md text-primary hover:underline"
                            >
                              Se tilbud
                            </Link>
                          )}
                        </div>
                      </div>

                      {inquiry.description && (
                        <p className="font-body-md text-body-md text-on-surface-variant">{inquiry.description}</p>
                      )}

                      {(inquiry.priority || inquiry.expectedValueDkk != null || inquiry.winProbabilityPercent != null || inquiry.expectedCloseDate) && (
                        <p className="font-body-md text-[12px] text-on-surface-variant">
                          {inquiry.priority && `Prioritet: ${PRIORITY_LABELS[inquiry.priority]}`}
                          {inquiry.expectedValueDkk != null && ` · Forventet værdi: ${inquiry.expectedValueDkk} kr.`}
                          {inquiry.winProbabilityPercent != null && ` · Sandsynlighed: ${inquiry.winProbabilityPercent}%`}
                          {inquiry.expectedCloseDate && ` · Forventet lukning: ${inquiry.expectedCloseDate}`}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <p className="font-body-md text-[12px] text-on-surface-variant">
                          {inquiry.followUpAt
                            ? `Opfølgning: ${formatCopenhagenDayLabel(inquiry.followUpAt)}`
                            : "Ingen opfølgningsdato"}
                        </p>
                        {!canFollowUp && (
                          <Button
                            type="button"
                            variant="secondary"
                            disabled={pendingInquiryId === inquiry.id}
                            onClick={() => handleStatusChange(inquiry.id, "contacted")}
                          >
                            Genåbn
                          </Button>
                        )}
                        {canFollowUp && (
                          <div className="flex flex-wrap items-center justify-end gap-2">
                            {inquiry.customerId === null && (
                              <select
                                value={pickedCustomerByInquiry[inquiry.id] ?? ""}
                                onChange={(e) =>
                                  setPickedCustomerByInquiry((current) => ({ ...current, [inquiry.id]: e.target.value }))
                                }
                                className="bg-surface border border-outline-variant rounded-lg px-3 py-2 font-body-md text-body-md text-on-surface"
                              >
                                <option value="" disabled>
                                  Vælg kunde…
                                </option>
                                {customers.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.name}
                                  </option>
                                ))}
                              </select>
                            )}
                            {(inquiry.customerId !== null || pickedCustomerByInquiry[inquiry.id]) && (
                              <Button
                                type="button"
                                variant="secondary"
                                disabled={pendingInquiryId === inquiry.id}
                                onClick={() => handleConvert(inquiry)}
                              >
                                Konvertér til tilbud
                              </Button>
                            )}
                            <Button
                              type="button"
                              variant="secondary"
                              disabled={pendingInquiryId === inquiry.id}
                              onClick={() => handleStatusChange(inquiry.id, "closed")}
                            >
                              Markér som lukket
                            </Button>
                            <Button
                              type="button"
                              variant="secondary"
                              onClick={() => setComposerInquiryId(composerInquiryId === inquiry.id ? null : inquiry.id)}
                            >
                              Send opfølgning
                            </Button>
                          </div>
                        )}
                      </div>

                      {composerInquiryId === inquiry.id && (
                        <FollowUpComposer
                          inquiryId={inquiry.id}
                          defaultChannel={inquiry.contactEmail || linkedCustomer?.email ? "email" : "sms"}
                          onClose={() => setComposerInquiryId(null)}
                        />
                      )}
                    </Card>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function FollowUpComposer({
  inquiryId,
  defaultChannel,
  onClose,
}: {
  inquiryId: number;
  defaultChannel: "email" | "sms";
  onClose: () => void;
}) {
  const [channel, setChannel] = useState<"email" | "sms">(defaultChannel);
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const { showToast } = useToast();

  async function handleSend() {
    setPending(true);
    try {
      const result = await sendInquiryFollowUpAction(inquiryId, channel, message);
      if (result.error) {
        showToast(result.error, "error");
      } else {
        showToast("Opfølgning sendt");
        setMessage("");
        onClose();
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="border-t border-outline-variant pt-3 space-y-3">
      <div className="flex gap-4">
        <label className="flex items-center gap-2 font-body-md text-body-md text-on-surface">
          <input type="radio" checked={channel === "email"} onChange={() => setChannel("email")} />
          E-mail
        </label>
        <label className="flex items-center gap-2 font-body-md text-body-md text-on-surface">
          <input type="radio" checked={channel === "sms"} onChange={() => setChannel("sms")} />
          SMS
        </label>
      </div>
      <textarea
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        rows={3}
        placeholder="Skriv en besked…"
        className="w-full bg-surface border border-outline-variant rounded-lg px-3 py-2 font-body-md text-body-md text-on-surface focus:outline-none focus:border-primary"
      />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onClose}>
          Annuller
        </Button>
        <Button type="button" onClick={handleSend} disabled={pending || !message.trim()}>
          {pending ? "Sender…" : "Send"}
        </Button>
      </div>
    </div>
  );
}
