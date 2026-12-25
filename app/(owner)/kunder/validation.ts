import { z } from "zod";

export const createCustomerSchema = z.object({
  type: z.enum(["private", "business"]),
  name: z.string().min(1, "Navn er påkrævet"),
  cvr: z
    .string()
    .trim()
    .optional()
    .refine((v) => v === undefined || /^\d{8}$/.test(v), "CVR skal være 8 cifre"),
  email: z.string().trim().toLowerCase().email("Ugyldig e-mailadresse").optional(),
  phone: z.string().trim().optional(),
  discountPercent: z.coerce
    .number()
    .min(0, "Rabat skal være mellem 0 og 100")
    .max(100, "Rabat skal være mellem 0 og 100")
    .optional(),
  discountNote: z.string().trim().optional(),
});

export function parseCreateCustomerInput(formData: FormData) {
  return createCustomerSchema.safeParse({
    type: formData.get("type"),
    name: formData.get("name"),
    cvr: formData.get("cvr") || undefined,
    email: formData.get("email") || undefined,
    phone: formData.get("phone") || undefined,
    discountPercent: formData.get("discountPercent") || undefined,
    discountNote: formData.get("discountNote") || undefined,
  });
}
