"use server";

import { requireInstructor } from "@/server/checkpoints";
import { requestParticipantPurge } from "@/server/retention";
import { toUserFacingMessage } from "@/server/user-facing-error";

export type ActionResult = { ok: true } | { error: string };

/**
 * No `revalidatePath` here -- the participant this deletes no longer
 * exists, so there is nothing on this page left to refresh. The client
 * navigates away on success (see danger-zone.tsx).
 */
export async function purgeParticipantAction(participantId: string): Promise<ActionResult> {
  const instructor = await requireInstructor();

  try {
    await requestParticipantPurge(instructor.id, participantId);
  } catch (error) {
    return { error: toUserFacingMessage(error) };
  }

  return { ok: true };
}
