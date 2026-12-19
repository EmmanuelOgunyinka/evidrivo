export type EvidenceStatus =
  | "sufficient" | "mixed" | "insufficient" | "review_required";

export type ClusterState = "unreviewed" | "confirmed" | "rejected";

export interface StatusInput {
  runFailed: boolean;
  isUnclustered: boolean;
  clusterState: ClusterState;
  /** Chosen by the instructor at confirm time. Never written from model output. */
  confirmedStatus: EvidenceStatus | null;
  memberConfidence: number;
  confidenceFloor: number;
  instructorOverride: EvidenceStatus | null;
}

/**
 * Derives one participant-objective evidence status.
 *
 * Note what this function does NOT take: any model-produced status,
 * label, or description. The only way to reach a value other than
 * `review_required` is through `instructorOverride` or a `confirmed`
 * cluster whose status a human chose.
 */
const VALID_STATUSES = new Set<EvidenceStatus>([
  "sufficient", "mixed", "insufficient", "review_required",
]);

export function deriveEvidenceStatus(input: StatusInput): EvidenceStatus {
  if (input.instructorOverride != null && VALID_STATUSES.has(input.instructorOverride)) {
    return input.instructorOverride;
  }
  if (input.runFailed) return "review_required";
  if (input.isUnclustered) return "review_required";
  if (input.clusterState !== "confirmed") return "review_required";
  if (input.confirmedStatus === null) return "review_required";
  if (!(input.memberConfidence >= input.confidenceFloor)) return "review_required";
  return input.confirmedStatus;
}
