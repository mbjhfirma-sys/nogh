"use server";

import { AuthError } from "next-auth";
import { signIn } from "@/auth";
import { createOrganizationWithOwner } from "@/lib/data/organizations";
import { parseCreateAccountInput } from "./validation";

export type SignUpResult = { error?: string };

export async function signUpAction(input: unknown): Promise<SignUpResult> {
  const parsed = parseCreateAccountInput(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Ugyldige oplysninger" };
  }
  const data = parsed.data;

  try {
    await createOrganizationWithOwner({
      companyName: data.companyName,
      cvr: data.cvr,
      address: data.address,
      postalCode: data.postalCode,
      city: data.city,
      ownerName: data.name,
      ownerEmail: data.email,
      ownerPassword: data.password,
    });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kunne ikke oprette kontoen" };
  }

  try {
    await signIn("credentials", { email: data.email, password: data.password, redirect: false });
  } catch (err) {
    if (err instanceof AuthError) {
      // The organization/owner rows above are already committed - signup
      // itself succeeded. A failure here (e.g. the shared login rate
      // limiter, or a transient blip) just means the automatic sign-in
      // didn't complete, not that the account doesn't exist.
      return { error: "Kontoen blev oprettet, men automatisk login fejlede. Log ind med din emailadresse og adgangskode." };
    }
    throw err;
  }

  return {};
}
