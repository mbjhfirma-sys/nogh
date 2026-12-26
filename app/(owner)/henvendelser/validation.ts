import { z } from "zod";
import { copenhagenDateTimeToUTC } from "@/lib/time";

export const createInquirySchema = z
  .object({
    customerId: z.coerce.number().optional(),
    contactName: z.string().trim().optional(),
    contactEmail: z.string().trim().toLowerCase().email("Ugyldig e-mailadresse").optional(),
    contactPhone: z.string().trim().optional(),
    subject: z.string().min(1, "Emne er påkrævet"),
    description: z.string().trim().optional(),
    // A plain "YYYY-MM-DD" from the date input. Stored as the last minute of that
    // day in Copenhagen, so a follow-up only counts as overdue once its day is over.
    followUpAt: z.iso
      .date("Ugyldig opfølgningsdato")
      .transform((date) => copenhagenDateTimeToUTC(date, "23:59"))
      .optional(),
    winProbabilityPercent: z.coerce.number().min(0).max(100).optional(),
    expectedValueDkk: z.coerce.number().min(0).optional(),
    priority: z.enum(["low", "medium", "high"]).optional(),
    expectedCloseDate: z.iso.date("Ugyldig dato").optional(),
  })
  .refine((data) => data.customerId !== undefined || !!(data.contactName || data.contactEmail || data.contactPhone), {
    message: "Angiv en kunde eller kontaktoplysninger",
  });

export function parseCreateInquiryInput(formData: FormData) {
  return createInquirySchema.safeParse({
    customerId: formData.get("customerId") || undefined,
    contactName: formData.get("contactName") || undefined,
    contactEmail: formData.get("contactEmail") || undefined,
    contactPhone: formData.get("contactPhone") || undefined,
    subject: formData.get("subject"),
    description: formData.get("description") || undefined,
    followUpAt: formData.get("followUpAt") || undefined,
    winProbabilityPercent: formData.get("winProbabilityPercent") || undefined,
    expectedValueDkk: formData.get("expectedValueDkk") || undefined,
    priority: formData.get("priority") || undefined,
    expectedCloseDate: formData.get("expectedCloseDate") || undefined,
  });
}
