"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { signQaChecklistByToken, QA_CHECKLIST_RESPONSE_INVALID, type QaChecklist } from "@/lib/data/qa-checklists";
import { notifyChange } from "@/lib/realtime";

// No session on this path at all - the opaque token in the URL is the sole
// authorization boundary (see getQaChecklistByToken's own doc comment in
// lib/data/qa-checklists.ts). Mirrors app/tilbud-svar/[token]/actions.ts's
// own callerIp exactly.
async function callerIp(): Promise<string> {
  const headerList = await headers();
  return headerList.get("x-forwarded-for") ?? "unknown";
}

// The caller is anonymous, so only the one message written for them is passed
// on; anything else (a database error, say) is logged and replaced.
function publicErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message === QA_CHECKLIST_RESPONSE_INVALID) return err.message;
  console.error("Public QA checklist signing failed", err);
  return "Noget gik galt. Prøv igen, eller kontakt virksomheden bag rapporten.";
}

export type SignQaChecklistActionResult = { data?: QaChecklist; error?: string };

export async function signQaChecklistAction(token: string, name: string): Promise<SignQaChecklistActionResult> {
  try {
    const ip = await callerIp();
    const checklist = await signQaChecklistByToken(token, name, ip);
    revalidatePath(`/qa-underskrift/${token}`);
    notifyChange();
    return { data: checklist };
  } catch (err) {
    return { error: publicErrorMessage(err) };
  }
}
