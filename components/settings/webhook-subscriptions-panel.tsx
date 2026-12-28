"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import {
  createWebhookSubscriptionAction,
  toggleWebhookSubscriptionAction,
  listWebhookDeliveriesAction,
} from "@/app/(owner)/indstillinger/integrationer/actions";

interface WebhookSubscription {
  id: number;
  url: string;
  eventTypes: string[];
  createdAt: Date;
  disabledAt: Date | null;
}

interface WebhookDelivery {
  id: number;
  eventType: string;
  status: string;
  attempts: number;
  createdAt: Date;
}

// Only two event types are actually wireable in this codebase today - see
// lib/data/projects.ts's and lib/data/quotes.ts's emitWebhookEvent call
// sites. invoice.paid isn't offered here since there is no customer-facing
// invoices feature on this branch to emit it from.
const EVENT_TYPES: { value: string; label: string }[] = [
  { value: "quote.accepted", label: "Tilbud accepteret" },
  { value: "project.created", label: "Projekt oprettet" },
  { value: "invoice.paid", label: "Faktura betalt" },
];

const EVENT_LABELS: Record<string, string> = Object.fromEntries(EVENT_TYPES.map((e) => [e.value, e.label]));

const DELIVERY_STATUS_LABEL: Record<string, string> = {
  pending: "Afventer",
  delivered: "Leveret",
  failed: "Fejlet",
};

const DATE_FORMAT = new Intl.DateTimeFormat("da-DK", { dateStyle: "medium", timeZone: "Europe/Copenhagen" });
const DATETIME_FORMAT = new Intl.DateTimeFormat("da-DK", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Europe/Copenhagen",
});

function CreateWebhookDialog() {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState("");
  const [selectedTypes, setSelectedTypes] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [isPending, startTransition] = useTransition();
  const router = useRouter();
  const { showToast } = useToast();

  function reset() {
    setUrl("");
    setSelectedTypes([]);
    setError(null);
    setSecret(null);
    setConfirmed(false);
  }

  function toggleType(value: string, checked: boolean) {
    setSelectedTypes((prev) => (checked ? [...prev, value] : prev.filter((v) => v !== value)));
  }

  function handleCreate() {
    startTransition(async () => {
      const result = await createWebhookSubscriptionAction(url, selectedTypes);
      if (result.error || !result.secret) {
        setError(result.error ?? "Kunne ikke oprette webhook");
        return;
      }
      setError(null);
      setSecret(result.secret);
      router.refresh();
    });
  }

  async function handleCopy() {
    if (!secret) return;
    await navigator.clipboard.writeText(secret);
    showToast("Hemmelighed kopieret");
  }

  function handleClose() {
    setOpen(false);
    reset();
  }

  return (
    <>
      <Button type="button" onClick={() => setOpen(true)}>
        Opret ny webhook
      </Button>
      {open && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-surface-container-lowest rounded-xl p-container-padding w-full max-w-md space-y-4">
            {!secret ? (
              <>
                <h3 className="font-headline-md text-headline-md text-on-surface">Opret ny webhook</h3>
                <div>
                  <label className="block font-label-md text-label-md text-on-surface-variant mb-1">URL</label>
                  <Input
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    placeholder="https://dit-system.dk/webhooks/simpledesk"
                    autoFocus
                  />
                </div>
                <div>
                  <label className="block font-label-md text-label-md text-on-surface-variant mb-2">Hændelser</label>
                  <div className="space-y-2">
                    {EVENT_TYPES.map((eventType) => (
                      <label key={eventType.value} className="flex items-center gap-2 font-body-md text-body-md text-on-surface">
                        <input
                          type="checkbox"
                          checked={selectedTypes.includes(eventType.value)}
                          onChange={(e) => toggleType(eventType.value, e.target.checked)}
                        />
                        {eventType.label}
                      </label>
                    ))}
                  </div>
                </div>
                {error && <p className="font-body-md text-body-md text-error">{error}</p>}
                <div className="flex justify-end gap-2 pt-2">
                  <Button type="button" variant="secondary" onClick={handleClose}>
                    Annuller
                  </Button>
                  <Button
                    type="button"
                    disabled={isPending || url.trim().length === 0 || selectedTypes.length === 0}
                    onClick={handleCreate}
                  >
                    {isPending ? "Opretter…" : "Opret"}
                  </Button>
                </div>
              </>
            ) : (
              <>
                <h3 className="font-headline-md text-headline-md text-on-surface">Webhook oprettet</h3>
                <p className="font-body-md text-body-md text-on-surface-variant">
                  Gem denne signeringshemmelighed et sikkert sted nu - den vises ikke igen. Brug den til at verificere
                  X-Simpledesk-Signature-headeren på jeres modtagne leverancer.
                </p>
                <div className="flex gap-2">
                  <pre className="flex-1 font-body-md text-[12px] text-on-surface bg-surface-container-low border border-outline-variant rounded-lg px-3 py-2 overflow-x-auto whitespace-pre-wrap break-all">
                    {secret}
                  </pre>
                  <Button type="button" variant="secondary" onClick={handleCopy}>
                    Kopiér
                  </Button>
                </div>
                <label className="flex items-center gap-2 font-body-md text-body-md text-on-surface">
                  <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
                  Jeg har gemt hemmeligheden
                </label>
                <div className="flex justify-end pt-2">
                  <Button type="button" disabled={!confirmed} onClick={handleClose}>
                    Luk
                  </Button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}

function DeliveryHistory({ subscriptionId }: { subscriptionId: number }) {
  const [deliveries, setDeliveries] = useState<WebhookDelivery[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleLoad() {
    startTransition(async () => {
      const result = await listWebhookDeliveriesAction(subscriptionId);
      if (result.error) {
        setError(result.error);
        return;
      }
      setError(null);
      setDeliveries(result.deliveries ?? []);
    });
  }

  if (deliveries === null) {
    return (
      <div className="flex flex-col items-start gap-1 shrink-0">
        <Button type="button" variant="secondary" disabled={isPending} onClick={handleLoad} className="shrink-0">
          {isPending ? "Henter…" : "Vis leverancer"}
        </Button>
        {error && <p className="font-label-md text-label-md text-error">{error}</p>}
      </div>
    );
  }

  return (
    <div className="w-full space-y-2 pt-2 border-t border-surface-variant">
      {error && <p className="font-body-md text-body-md text-error">{error}</p>}
      {deliveries.length === 0 ? (
        <p className="font-label-md text-label-md text-on-surface-variant">Ingen leverancer endnu.</p>
      ) : (
        <div className="space-y-1.5">
          {deliveries.map((delivery) => (
            <div key={delivery.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-label-md text-label-md text-on-surface-variant">
              <span className="shrink-0">{DATETIME_FORMAT.format(delivery.createdAt)}</span>
              <span className="flex-1 min-w-[120px]">{EVENT_LABELS[delivery.eventType] ?? delivery.eventType}</span>
              <span
                className={
                  delivery.status === "delivered"
                    ? "font-semibold text-[#0F7A3D]"
                    : delivery.status === "failed"
                      ? "font-semibold text-error"
                      : "text-on-surface-variant"
                }
              >
                {DELIVERY_STATUS_LABEL[delivery.status] ?? delivery.status}
              </span>
              <span>{delivery.attempts} forsøg</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function SubscriptionRow({ subscription }: { subscription: WebhookSubscription }) {
  const [isPending, startTransition] = useTransition();
  const router = useRouter();
  const { showToast } = useToast();
  const enabled = subscription.disabledAt === null;

  function handleToggle() {
    startTransition(async () => {
      const result = await toggleWebhookSubscriptionAction(subscription.id, !enabled);
      if (result.error) {
        showToast(result.error, "error");
      } else {
        showToast(enabled ? "Webhook deaktiveret" : "Webhook aktiveret");
        router.refresh();
      }
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-3 p-4">
      <div className="flex-1 min-w-[200px]">
        <p className="font-body-md text-body-md text-on-surface font-medium break-all">{subscription.url}</p>
        <p className="font-label-md text-label-md text-on-surface-variant">
          {subscription.eventTypes.map((t) => EVENT_LABELS[t] ?? t).join(", ")} · Oprettet{" "}
          {DATE_FORMAT.format(subscription.createdAt)}
        </p>
      </div>
      <span
        className={
          enabled
            ? "font-label-md text-label-md font-semibold text-[#0F7A3D] shrink-0"
            : "font-label-md text-label-md text-on-surface-variant shrink-0"
        }
      >
        {enabled ? "Aktiv" : "Deaktiveret"}
      </span>
      <Button type="button" variant="secondary" disabled={isPending} onClick={handleToggle} className="shrink-0">
        {enabled ? "Deaktiver" : "Aktiver"}
      </Button>
      <DeliveryHistory subscriptionId={subscription.id} />
    </div>
  );
}

export function WebhookSubscriptionsPanel({ subscriptions }: { subscriptions: WebhookSubscription[] }) {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h4 className="font-title-lg text-title-lg text-on-surface">Webhooks</h4>
        <CreateWebhookDialog />
      </div>

      {subscriptions.length === 0 ? (
        <p className="font-body-md text-body-md text-on-surface-variant">Ingen webhooks oprettet endnu.</p>
      ) : (
        <div className="bg-surface-container-lowest rounded-xl border border-surface-variant divide-y divide-surface-variant">
          {subscriptions.map((subscription) => (
            <SubscriptionRow key={subscription.id} subscription={subscription} />
          ))}
        </div>
      )}
    </div>
  );
}
