"use server";

import { recordConsent, submitResponses } from "@/server/participants";
import { toUserFacingMessage } from "@/server/user-facing-error";

export type ConsentResult =
  | { status: "ok" }
  | { status: "declined" }
  | { status: "unavailable" };

/**
 * Backs the "I agree" form. `recordConsent`'s own three-way return already
 * distinguishes ok/declined/invalid; this only renames "invalid" to the
 * same "unavailable" vocabulary the rest of this route uses, so a
 * concurrently-consumed or newly-closed link reads identically to one that
 * never existed.
 */
export async function consentFormAction(
  token: string,
  _prevState: ConsentResult | null,
  formData: FormData,
): Promise<ConsentResult> {
  const instructional = formData.get("instructional") === "on";
  const research = formData.get("research") === "on";
  const result = await recordConsent(token, { instructional, research });
  if (result === "invalid") return { status: "unavailable" };
  if (result === "declined") return { status: "declined" };
  return { status: "ok" };
}

/**
 * Backs the separate "I do not want to take part" control. Always records
 * an explicit decline -- it never reads the research checkbox, since
 * declining instructional consent means research consent cannot apply
 * either (recordConsent enforces the same rule server-side).
 */
export async function declineFormAction(
  token: string,
  // Neither is read: useActionState's calling convention requires this
  // shape, but declining never depends on the prior state or on anything
  // the participant typed into the form.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _prevState: ConsentResult | null,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _formData: FormData,
): Promise<ConsentResult> {
  const result = await recordConsent(token, { instructional: false, research: false });
  if (result === "invalid") return { status: "unavailable" };
  return { status: "declined" };
}

export type SubmitResult =
  | { status: "ok"; completionCode: string }
  | { status: "unavailable" }
  | { status: "error"; message: string };

export async function submitFormAction(
  token: string,
  answers: { questionId: string; text: string }[],
): Promise<SubmitResult> {
  try {
    const result = await submitResponses(token, answers);
    if (!result) return { status: "unavailable" };
    return { status: "ok", completionCode: result.completionCode };
  } catch (error) {
    // Never return error.message verbatim to a student -- only the small
    // allowlist in user-facing-error.ts passes through unchanged.
    return { status: "error", message: toUserFacingMessage(error) };
  }
}
