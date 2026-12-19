"use server";

import { revalidatePath } from "next/cache";
import { requireInstructor } from "@/server/checkpoints";
import { overrideStatus } from "@/server/summary";
import { toUserFacingMessage } from "@/server/user-facing-error";
import type { EvidenceStatus } from "@/assessment-engine/status";

export type ActionResult = { ok: true } | { error: string };

const VALID_STATUSES = new Set<EvidenceStatus>([
  "sufficient", "mixed", "insufficient", "review_required",
]);

export async function overrideStatusAction(
  checkpointId: string,
  participantId: string,
  objectiveId: string,
  runId: string,
  status: string,
  note: string,
): Promise<ActionResult> {
  const instructor = await requireInstructor();

  if (!VALID_STATUSES.has(status as EvidenceStatus)) {
    return { error: "Choose the status this response demonstrates." };
  }

  try {
    await overrideStatus({
      instructorId: instructor.id,
      participantId,
      objectiveId,
      runId,
      status: status as EvidenceStatus,
      note: note.trim() || undefined,
    });
  } catch (error) {
    return { error: toUserFacingMessage(error) };
  }

  revalidatePath(`/checkpoints/${checkpointId}/summary`);
  revalidatePath(`/checkpoints/${checkpointId}/participants/${participantId}`);
  return { ok: true };
}
