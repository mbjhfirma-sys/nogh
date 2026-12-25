import { requireOwnerSession } from "@/lib/data/session";
import { listCustomers } from "@/lib/data/customers";
import { CustomerRoster } from "@/components/customers/customer-roster";

export default async function KunderPage() {
  const session = await requireOwnerSession();
  const customers = await listCustomers(session);

  return <CustomerRoster customers={customers} />;
}
