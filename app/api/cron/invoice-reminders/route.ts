import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { organizations, users } from "@/db/schema";
import { getInvoicesNeedingReminder, sendInvoiceReminder } from "@/lib/data/invoices";
import type { AppSession } from "@/lib/data/session";

// CRON_SECRET - checked below against the request's Authorization header,
// per Vercel's documented cron-route pattern (vercel.json's crons entry
// invokes this path on its schedule, sending `Authorization: Bearer
// <CRON_SECRET>`). Not currently configured in this environment - same
// disclosure as CLAUDE.md's BLOB_READ_WRITE_TOKEN/RESEND_API_KEY entries.
// Without it set on the host, every request here (including Vercel's own
// scheduled one) gets a 401. This route is reachable and testable today by
// calling it directly with the right header (see route.test.ts); whether
// Vercel's scheduler actually invokes it on the cron schedule in
// vercel.json has not been, and cannot be, verified without a live Vercel
// deployment.
export async function GET(request: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response(null, { status: 401 });
  }

  const orgs = await db.select({ id: organizations.id }).from(organizations);

  for (const org of orgs) {
    // There is only ever one owner per organization (see db/schema.ts's
    // users.archivedAt comment) - requireOwner only checks session.user.role,
    // so any owner's id authorizes this org's own reminder run.
    const [owner] = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.organizationId, org.id), eq(users.role, "owner")))
      .limit(1);
    if (!owner) continue;

    const session: AppSession = { user: { id: owner.id, role: "owner", organizationId: org.id } };

    let dueReminders: Awaited<ReturnType<typeof getInvoicesNeedingReminder>> = [];
    try {
      dueReminders = await getInvoicesNeedingReminder(session);
    } catch (err) {
      // Same reasoning as the per-invoice catch below: one organization's
      // lookup failure must not abort every other organization's sweep.
      console.error(`invoice-reminders cron: failed to look up due reminders for organization ${org.id}`, err);
      continue;
    }

    for (const invoice of dueReminders) {
      try {
        await sendInvoiceReminder(session, invoice.id);
      } catch (err) {
        // One organization's bad invoice (e.g. a customer with no email on
        // record) must not abort every other organization's run.
        console.error(`invoice-reminders cron: failed to send reminder for invoice ${invoice.id}`, err);
      }
    }
  }

  return new Response(null, { status: 200 });
}
