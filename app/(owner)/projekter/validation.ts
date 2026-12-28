import { z } from "zod";

export const createProjectSchema = z
  .object({
    name: z.string().min(1, "Navn er påkrævet"),
    // Optional here: a Etape/Blok created under a parent inherits the
    // parent's address (see lib/data/projects.ts createProject) unless the
    // owner gives it a different one - only a top-level project must have
    // its own.
    address: z.string().optional(),
    description: z.string().optional(),
    startDate: z.string().optional(),
    endDate: z.string().optional(),
    parentProjectId: z.coerce.number().optional(),
    customerId: z.coerce.number().optional(),
    customerAddressId: z.coerce.number().optional(),
  })
  .refine((data) => data.parentProjectId != null || !!data.address?.trim(), {
    message: "Adresse er påkrævet",
    path: ["address"],
  });

export function parseCreateProjectInput(formData: FormData) {
  return createProjectSchema.safeParse({
    name: formData.get("name"),
    address: formData.get("address") || undefined,
    description: formData.get("description") || undefined,
    startDate: formData.get("startDate") || undefined,
    endDate: formData.get("endDate") || undefined,
    parentProjectId: formData.get("parentProjectId") || undefined,
    customerId: formData.get("customerId") || undefined,
    customerAddressId: formData.get("customerAddressId") || undefined,
  });
}

export const updateProjectSchema = z.object({
  name: z.string().min(1, "Navn er påkrævet"),
  address: z.string().min(1, "Adresse er påkrævet"),
  description: z.string().nullable().optional(),
  startDate: z.string().nullable().optional(),
  endDate: z.string().nullable().optional(),
  customerId: z.coerce.number().nullable().optional(),
  customerAddressId: z.coerce.number().nullable().optional(),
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

export function parseUpdateProjectInput(formData: FormData) {
  return updateProjectSchema.safeParse({
    name: formData.get("name"),
    address: formData.get("address"),
    description: clearableField(formData, "description"),
    startDate: clearableField(formData, "startDate"),
    endDate: clearableField(formData, "endDate"),
    customerId: clearableField(formData, "customerId"),
    customerAddressId: clearableField(formData, "customerAddressId"),
  });
}

export const projectStatusSchema = z.enum(["planned", "active", "completed"]);

export function parseProjectStatusInput(formData: FormData) {
  return projectStatusSchema.safeParse(formData.get("status"));
}

export const updateProjectTargetSchema = z.object({
  targetHours: z
    .string()
    .optional()
    .transform((v) => (v && v.trim() !== "" ? Number(v) : null))
    .refine((v) => v === null || (Number.isFinite(v) && v > 0), { message: "Tidsmål skal være et positivt tal" }),
});

export function parseUpdateProjectTargetInput(formData: FormData) {
  return updateProjectTargetSchema.safeParse({
    targetHours: formData.get("targetHours") || undefined,
  });
}

export const createExtraWorkCaseSchema = z.object({
  projectId: z.coerce.number(),
  title: z.string().min(1, "Titel er påkrævet"),
  description: z.string().optional(),
  tagProjectIds: z.array(z.coerce.number()).default([]),
});

export function parseCreateExtraWorkCaseInput(formData: FormData) {
  return createExtraWorkCaseSchema.safeParse({
    projectId: formData.get("projectId"),
    title: formData.get("title"),
    tagProjectIds: formData.getAll("tagProjectIds"),
    description: formData.get("description") || undefined,
  });
}

export const updateExtraWorkCaseLocationSchema = z.object({
  // .positive(), not bare z.coerce.number(): formData.get() returns null for
  // a missing field, and Number(null) is 0, not NaN - without this a missing
  // newProjectId would silently coerce to 0 and pass.
  newProjectId: z.coerce.number().positive("Vælg et projekt"),
  tagProjectIds: z.array(z.coerce.number()).default([]),
});

export function parseUpdateExtraWorkCaseLocationInput(formData: FormData) {
  return updateExtraWorkCaseLocationSchema.safeParse({
    newProjectId: formData.get("newProjectId"),
    tagProjectIds: formData.getAll("tagProjectIds"),
  });
}

export const updateExtraWorkCaseSchema = z.object({
  title: z.string().min(1, "Titel er påkrævet"),
  description: z.string().optional(),
});

export function parseUpdateExtraWorkCaseInput(formData: FormData) {
  return updateExtraWorkCaseSchema.safeParse({
    title: formData.get("title"),
    description: formData.get("description") || undefined,
  });
}
