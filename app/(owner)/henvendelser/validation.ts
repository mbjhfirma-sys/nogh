import { z } from "zod";

export const createInquirySchema = z
  .object({
    customerId: z.coerce.number().optional(),
    contactName: z.string().trim().optional(),
    contactEmail: z.string().trim().toLowerCase().email("Ugyldig e-mailadresse").optional(),
    contactPhone: z.string().trim().optional(),
    subject: z.string().min(1, "Emne er påkrævet"),
    description: z.string().trim().optional(),
    followUpAt: z.coerce.date().optional(),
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
  });
}
