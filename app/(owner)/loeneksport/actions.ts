"use server";

import { revalidatePath } from "next/cache";
import { requireOwnerSession } from "@/lib/data/session";
import { markPeriodAsPaid } from "@/lib/data/payroll";
import { notifyChange } from "@/lib/realtime";

export async function markPeriodAsPaidAction(periodStart: string, periodEnd: string) {
  const session = await requireOwnerSession();
  await markPeriodAsPaid(session, periodStart, periodEnd);
  revalidatePath("/loeneksport");
  notifyChange();
}
