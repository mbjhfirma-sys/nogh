import { z } from "zod";

export const quoteLineItemSchema = z.object({
  description: z.string().min(1, "Beskrivelse er påkrævet"),
  category: z.string().trim().optional().nullable(),
  quantity: z.number().min(0, "Antal skal være 0 eller mere"),
  unit: z.string().trim().optional().nullable(),
  costPricePerUnit: z.number().min(0, "Kostpris skal være 0 eller mere"),
  sellPricePerUnit: z.number().min(0, "Salgspris skal være 0 eller mere"),
});

export const createQuoteSchema = z.object({
  customerId: z.number().int().positive("Kunde er påkrævet"),
  customerAddressId: z.number().int().positive().optional().nullable(),
  title: z.string().min(1, "Titel er påkrævet"),
  discountPercent: z
    .number()
    .min(0, "Rabat skal være mellem 0 og 100")
    .max(100, "Rabat skal være mellem 0 og 100")
    .optional()
    .nullable(),
  lineItems: z.array(quoteLineItemSchema),
});

export const updateQuoteDraftSchema = createQuoteSchema.extend({
  customerId: createQuoteSchema.shape.customerId.optional(),
});
