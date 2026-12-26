import { z } from "zod";

export const createAccountSchema = z.object({
  companyName: z.string().trim().min(1, "Udfyld firmanavnet."),
  cvr: z
    .string()
    .trim()
    .optional()
    .refine((v) => v === undefined || /^\d{8}$/.test(v), "CVR-nummeret skal bestå af 8 cifre."),
  address: z.string().trim().optional(),
  postalCode: z
    .string()
    .trim()
    .optional()
    .refine((v) => v === undefined || /^\d{4}$/.test(v), "Postnummeret skal bestå af 4 cifre."),
  city: z.string().trim().optional(),
  name: z.string().trim().min(1, "Udfyld dit navn."),
  email: z.string().trim().toLowerCase().email("Indtast en gyldig emailadresse."),
  password: z.string().min(8, "Adgangskoden skal være mindst 8 tegn."),
  acceptedTerms: z.boolean().refine((v) => v === true, "Du skal acceptere vilkårene for at fortsætte."),
});

export type CreateAccountInput = z.infer<typeof createAccountSchema>;

function undefinedIfBlank(value: unknown): unknown {
  return typeof value === "string" && value.trim() === "" ? undefined : value;
}

export function parseCreateAccountInput(data: unknown) {
  const d = (data ?? {}) as Record<string, unknown>;
  return createAccountSchema.safeParse({
    companyName: d.companyName,
    cvr: undefinedIfBlank(d.cvr),
    address: undefinedIfBlank(d.address),
    postalCode: undefinedIfBlank(d.postalCode),
    city: undefinedIfBlank(d.city),
    name: d.name,
    email: d.email,
    password: d.password,
    acceptedTerms: d.acceptedTerms,
  });
}
