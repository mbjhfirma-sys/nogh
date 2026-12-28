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
  paymentTermsDays: z.coerce.number().int().positive("Betalingsbetingelser skal være et positivt antal dage").optional(),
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
    paymentTermsDays: formData.get("paymentTermsDays") || undefined,
  });
}

export const updateCustomerSchema = createCustomerSchema.extend({
  cvr: createCustomerSchema.shape.cvr.nullable(),
  email: createCustomerSchema.shape.email.nullable(),
  phone: createCustomerSchema.shape.phone.nullable(),
  discountPercent: createCustomerSchema.shape.discountPercent.nullable(),
  discountNote: createCustomerSchema.shape.discountNote.nullable(),
  paymentTermsDays: createCustomerSchema.shape.paymentTermsDays.nullable(),
});

/**
 * For update forms: a field submitted blank means "clear this" (null), while one
 * missing from the form altogether means "leave it alone" (undefined). Drizzle's
 * .set() makes the same distinction - it writes null but skips undefined.
 */
function clearableField(formData: FormData, name: string) {
  if (!formData.has(name)) return undefined;
  const value = formData.get(name);
  return typeof value === "string" && value.trim() === "" ? null : value;
}

export function parseUpdateCustomerInput(formData: FormData) {
  return updateCustomerSchema.safeParse({
    type: formData.get("type"),
    name: formData.get("name"),
    cvr: clearableField(formData, "cvr"),
    email: clearableField(formData, "email"),
    phone: clearableField(formData, "phone"),
    discountPercent: clearableField(formData, "discountPercent"),
    discountNote: clearableField(formData, "discountNote"),
    paymentTermsDays: clearableField(formData, "paymentTermsDays"),
  });
}
