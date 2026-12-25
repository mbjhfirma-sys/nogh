import { Badge } from "@/components/ui/badge";
import type { Quote } from "@/lib/data/quotes";

type QuoteStatus = Quote["status"];

const STATUS_LABELS: Record<QuoteStatus, string> = {
  draft: "Kladde",
  sent: "Sendt",
  accepted: "Accepteret",
  rejected: "Afvist",
};

const STATUS_VARIANT: Record<QuoteStatus, "neutral" | "primary" | "success" | "error"> = {
  draft: "neutral",
  sent: "primary",
  accepted: "success",
  rejected: "error",
};

export function QuoteStatusBadge({ status }: { status: QuoteStatus }) {
  return <Badge variant={STATUS_VARIANT[status]}>{STATUS_LABELS[status]}</Badge>;
}
