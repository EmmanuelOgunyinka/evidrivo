"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import {
  approveQuestion, closeCheckpoint, draftQuestionsFor, publishCheckpoint, requireInstructor,
} from "@/server/checkpoints";
import { generateParticipantLinks } from "@/server/participants";
import { toUserFacingMessage } from "@/server/user-facing-error";

export async function draftAction(checkpointId: string): Promise<void> {
  const instructor = await requireInstructor();
  // draftQuestionsFor establishes ownership itself (M6) -- no separate
  // pre-check needed here.
  await draftQuestionsFor(instructor.id, checkpointId);
  revalidatePath(`/checkpoints/${checkpointId}/author`);
}

export async function approveAction(
  checkpointId: string,
  questionId: string,
  _prevState: unknown,
  formData: FormData,
): Promise<{ error: string } | { ok: true }> {
  const instructor = await requireInstructor();

  const finalText = String(formData.get("finalText") ?? "");
  try {
    // approveQuestion establishes ownership and existence in one atomic,
    // non-oracle-revealing step (I5) -- no separate pre-check here.
    await approveQuestion({ instructorId: instructor.id, questionId, finalText });
  } catch (error) {
    // Never return error.message verbatim: it can distinguish "this
    // question doesn't exist" from "this checkpoint belongs to someone
    // else", which is exactly the oracle "not found, never forbidden"
    // exists to prevent. Only a small allowlist of genuine validation
    // messages passes through unchanged.
    return { error: toUserFacingMessage(error) };
  }

  revalidatePath(`/checkpoints/${checkpointId}/author`);
  return { ok: true };
}

export async function publishAction(checkpointId: string): Promise<void> {
  const instructor = await requireInstructor();
  // publishCheckpoint establishes ownership itself -- no separate
  // pre-check needed here.
  await publishCheckpoint(instructor.id, checkpointId);
  redirect("/courses");
}

export type GenerateLinksResult =
  | { error: string }
  | { links: { label: string; url: string }[] };

/**
 * Generates a batch of one-time participant links for a published
 * checkpoint. The raw tokens embedded in the returned URLs exist only in
 * this response -- generateParticipantLinks never stores or logs them, so
 * an instructor who navigates away without copying them needs a fresh
 * batch, not a lookup.
 */
export async function generateLinksAction(
  checkpointId: string,
  _prevState: unknown,
  formData: FormData,
): Promise<GenerateLinksResult> {
  const instructor = await requireInstructor();
  const count = Number(formData.get("count") ?? "");

  if (!Number.isInteger(count) || count < 1 || count > 200) {
    return { error: "Enter a whole number of links to generate, between 1 and 200." };
  }

  let links: { label: string; url: string }[];
  try {
    links = await generateParticipantLinks(instructor.id, checkpointId, count);
  } catch (error) {
    return { error: toUserFacingMessage(error) };
  }

  revalidatePath(`/checkpoints/${checkpointId}/author`);
  return { links };
}

/**
 * Closing stops response collection and enqueues an "analysis" job per
 * question (see closeCheckpoint's own doc comment) -- it does not run
 * analysis itself. Those jobs run the next time something processes the
 * durable job queue (the /api/cron route).
 */
export async function closeCheckpointAction(checkpointId: string): Promise<void> {
  const instructor = await requireInstructor();
  // closeCheckpoint establishes ownership itself -- no separate pre-check
  // needed here.
  await closeCheckpoint(instructor.id, checkpointId);
  redirect(`/checkpoints/${checkpointId}/summary`);
}
