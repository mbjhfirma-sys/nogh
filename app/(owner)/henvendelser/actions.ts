"use server";

import { revalidatePath } from "next/cache";
import { requireOwnerSession } from "@/lib/data/session";
import { createInquiry, listInquiries, updateInquiryStatus } from "@/lib/data/customer-inquiries";
import { getCustomerDetail } from "@/lib/data/customers";
import { sendEmailToCustomer, sendSmsToCustomer } from "@/lib/data/customer-communications";
import { sendEmail } from "@/lib/email";
import { sendSms } from "@/lib/sms";
import { notifyChange } from "@/lib/realtime";
import { parseCreateInquiryInput } from "./validation";

/**
 * Same shape as lib/data/customer-communications.ts's own normalizeDanishPhone
 * (duplicated locally, not imported): GatewayAPI needs a full MSISDN, and the
 * no-customer-yet path below calls sendSms directly rather than through
 * sendSmsToCustomer, which normalizes internally.
 */
function normalizeDanishPhone(to: string): string {
  const digits = to.replace(/\D/g, "");
  return digits.length === 8 ? `45${digits}` : digits;
}

export type CreateInquiryResult = { error?: string };

export async function createInquiryAction(formData: FormData): Promise<CreateInquiryResult> {
  const parsed = parseCreateInquiryInput(formData);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Ugyldige data" };
  }
  const session = await requireOwnerSession();
  try {
    await createInquiry(session, parsed.data);
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke oprette henvendelse" };
  }
  revalidatePath("/henvendelser");
  notifyChange();
  return {};
}

export type SendFollowUpResult = { error?: string };

export async function sendInquiryFollowUpAction(
  inquiryId: number,
  channel: "email" | "sms",
  message: string
): Promise<SendFollowUpResult> {
  const session = await requireOwnerSession();
  try {
    const inquiries = await listInquiries(session);
    const inquiry = inquiries.find((i) => i.id === inquiryId);
    if (!inquiry) throw new Error("Henvendelse ikke fundet");

    if (inquiry.customerId !== null) {
      // Linked to a customer: route through customer-communications so the
      // message lands in that customer's own history. new-inquiry-dialog's
      // customer picker and its free-text contact fields are mutually
      // exclusive, so contactEmail/contactPhone is usually null here - fall
      // back to the customer's own address on file.
      const customer = await getCustomerDetail(session, inquiry.customerId);
      if (channel === "email") {
        const to = inquiry.contactEmail ?? customer.email;
        if (!to) throw new Error("Kunden har ingen e-mailadresse");
        await sendEmailToCustomer(session, inquiry.customerId, { to, subject: inquiry.subject, body: message });
      } else {
        const to = inquiry.contactPhone ?? customer.phone;
        if (!to) throw new Error("Kunden har intet telefonnummer");
        await sendSmsToCustomer(session, inquiry.customerId, { to, body: message });
      }
    } else {
      // No customer yet: customer_communications.customerId is NOT NULL, so
      // there is nothing to attach a row to - send directly and write nothing.
      if (channel === "email") {
        if (!inquiry.contactEmail) throw new Error("Ingen e-mailadresse at sende til");
        const result = await sendEmail(inquiry.contactEmail, inquiry.subject, message);
        if (!result) throw new Error("E-mail-afsendelse er ikke konfigureret endnu");
      } else {
        if (!inquiry.contactPhone) throw new Error("Intet telefonnummer at sende til");
        const result = await sendSms(normalizeDanishPhone(inquiry.contactPhone), message);
        if (!result) throw new Error("SMS-afsendelse er ikke konfigureret endnu");
      }
    }

    await updateInquiryStatus(session, inquiryId, "contacted");
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke sende opfølgning" };
  }
  revalidatePath("/henvendelser");
  notifyChange();
  return {};
}
