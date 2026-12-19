"use server";

import { revalidatePath } from "next/cache";
import { requireInstructor } from "@/server/checkpoints";
import {
  confirmCluster, markRunReviewed, mergeClusters, reassignMember, rejectCluster, splitCluster,
} from "@/server/review";
import { toUserFacingMessage } from "@/server/user-facing-error";
import type { EvidenceStatus } from "@/assessment-engine/status";

export type ActionResult = { ok: true } | { error: string };

const VALID_STATUSES = new Set<EvidenceStatus>([
  "sufficient", "mixed", "insufficient", "review_required",
]);

export async function confirmClusterAction(
  runId: string,
  clusterId: string,
  label: string,
  status: string,
): Promise<ActionResult> {
  const instructor = await requireInstructor();

  const trimmedLabel = label.trim();
  if (!trimmedLabel) return { error: "A label is required." };
  if (!VALID_STATUSES.has(status as EvidenceStatus)) {
    return { error: "Choose the status this cluster demonstrates." };
  }

  try {
    await confirmCluster({
      instructorId: instructor.id, clusterId, label: trimmedLabel, status: status as EvidenceStatus,
    });
  } catch (error) {
    return { error: toUserFacingMessage(error) };
  }

  revalidatePath(`/runs/${runId}/review`);
  return { ok: true };
}

export async function rejectClusterAction(runId: string, clusterId: string): Promise<ActionResult> {
  const instructor = await requireInstructor();
  // rejectCluster establishes ownership itself -- no separate pre-check here.
  try {
    await rejectCluster(instructor.id, clusterId);
  } catch (error) {
    return { error: toUserFacingMessage(error) };
  }
  revalidatePath(`/runs/${runId}/review`);
  return { ok: true };
}

export async function splitClusterAction(
  runId: string,
  clusterId: string,
  responseIds: string[],
  newLabel: string,
): Promise<ActionResult> {
  const instructor = await requireInstructor();

  const trimmedLabel = newLabel.trim();
  if (!trimmedLabel) return { error: "A label is required for the new cluster." };
  if (responseIds.length === 0) {
    return { error: "Select at least one response to split off." };
  }

  try {
    await splitCluster({ instructorId: instructor.id, clusterId, responseIds, newLabel: trimmedLabel });
  } catch (error) {
    return { error: toUserFacingMessage(error) };
  }

  revalidatePath(`/runs/${runId}/review`);
  return { ok: true };
}

export async function mergeClustersAction(
  runId: string,
  sourceClusterId: string,
  targetClusterId: string,
): Promise<ActionResult> {
  const instructor = await requireInstructor();

  if (!targetClusterId) return { error: "Choose a cluster to merge into." };

  try {
    await mergeClusters({ instructorId: instructor.id, sourceClusterId, targetClusterId });
  } catch (error) {
    return { error: toUserFacingMessage(error) };
  }

  revalidatePath(`/runs/${runId}/review`);
  return { ok: true };
}

export async function reassignMemberAction(
  runId: string,
  responseId: string,
  toClusterId: string | null,
): Promise<ActionResult> {
  const instructor = await requireInstructor();
  // reassignMember establishes ownership itself -- no separate pre-check here.
  try {
    await reassignMember({ instructorId: instructor.id, runId, responseId, toClusterId });
  } catch (error) {
    return { error: toUserFacingMessage(error) };
  }
  revalidatePath(`/runs/${runId}/review`);
  return { ok: true };
}

export async function markRunReviewedAction(
  runId: string,
  dismissUnclustered: boolean,
): Promise<ActionResult> {
  const instructor = await requireInstructor();
  try {
    await markRunReviewed(instructor.id, runId, { dismissUnclustered });
  } catch (error) {
    return { error: toUserFacingMessage(error) };
  }
  revalidatePath(`/runs/${runId}/review`);
  return { ok: true };
}
