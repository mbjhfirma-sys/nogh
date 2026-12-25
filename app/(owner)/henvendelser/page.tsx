import { requireOwnerSession } from "@/lib/data/session";
import { listInquiries, getOverdueFollowUps } from "@/lib/data/customer-inquiries";
import { listCustomers } from "@/lib/data/customers";
import { InquiryList } from "@/components/inquiries/inquiry-list";

export default async function HenvendelserPage() {
  const session = await requireOwnerSession();
  const [inquiries, overdue, customers] = await Promise.all([
    listInquiries(session),
    getOverdueFollowUps(session),
    listCustomers(session),
  ]);

  return (
    <InquiryList inquiries={inquiries} overdueInquiryIds={overdue.map((i) => i.id)} customers={customers} />
  );
}
