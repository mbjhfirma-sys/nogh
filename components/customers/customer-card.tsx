import Link from "next/link";
import { Card } from "@/components/ui/card";

export interface CustomerListItem {
  id: number;
  name: string;
  type: "private" | "business";
  cvr: string | null;
  phone: string | null;
}

const CUSTOMER_TYPE_LABELS: Record<CustomerListItem["type"], string> = {
  private: "Privat",
  business: "Erhverv",
};

const CUSTOMER_TYPE_BADGE_CLASSES: Record<CustomerListItem["type"], string> = {
  private: "bg-surface-container text-on-surface-variant",
  business: "bg-primary-fixed text-primary",
};

export function CustomerCard({ customer }: { customer: CustomerListItem }) {
  return (
    <Link href={`/kunder/${customer.id}`}>
      <Card className="p-[18px] hover:shadow-md transition-shadow flex flex-col gap-3">
        <div className="flex justify-between items-start gap-3">
          <h3 className="font-title-lg text-title-lg text-on-surface">{customer.name}</h3>
          <span
            className={`px-2.5 py-1 rounded-full font-label-md text-[10.5px] font-bold shrink-0 ${CUSTOMER_TYPE_BADGE_CLASSES[customer.type]}`}
          >
            {CUSTOMER_TYPE_LABELS[customer.type]}
          </span>
        </div>
        <div className="font-body-md text-[12px] text-on-surface-variant space-y-1">
          <p>{customer.cvr ? `CVR ${customer.cvr}` : "Intet CVR-nummer"}</p>
          <p>{customer.phone ?? "Intet telefonnummer"}</p>
        </div>
      </Card>
    </Link>
  );
}
