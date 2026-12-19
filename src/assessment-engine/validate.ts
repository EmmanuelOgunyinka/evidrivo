import { groundExcerpt } from "./grounding";
import { resolveMembership } from "./membership";
import { checkProhibitedConclusions } from "./prohibited";
import {
  type RawClusterSet, type ResponseId, type Result, type StudentResponse, ok,
} from "./types";

export interface ValidatedMember {
  responseId: ResponseId;
  excerpt: string | null;
  confidence: number;
}

export interface ValidatedCluster {
  label: string;
  description: string;
  members: ValidatedMember[];
}

export interface ValidatedClusterSet {
  clusters: ValidatedCluster[];
  unclustered: ResponseId[];
  invented: string[];
  duplicates: ResponseId[];
  ungroundedExcerpts: number;
}

/**
 * Runs the three gates in a fixed order.
 *
 *   1. prohibited  — fails the run; nothing is rendered
 *   2. completeness — fails the run; nothing is rendered
 *   3. grounding    — degrades one member to a null excerpt and is counted
 */
export function validateClusterSet(
  raw: RawClusterSet,
  responses: StudentResponse[],
): Result<ValidatedClusterSet> {
  const prohibited = checkProhibitedConclusions(raw.clusters);
  if (prohibited) return { ok: false, failure: prohibited };

  const membership = resolveMembership(raw, responses);
  if (!membership.ok) return membership;

  const textById = new Map(responses.map((r) => [r.id, r.text]));
  let ungroundedExcerpts = 0;

  const clusters: ValidatedCluster[] = membership.value.clusters.map((cluster) => ({
    label: cluster.label,
    description: cluster.description,
    members: cluster.members.map((member) => {
      const responseText = textById.get(member.responseId) ?? "";
      const excerpt = groundExcerpt(member.excerpt, responseText);
      if (excerpt === null) ungroundedExcerpts += 1;
      return { responseId: member.responseId, excerpt, confidence: member.confidence };
    }),
  }));

  return ok({
    clusters,
    unclustered: membership.value.unclustered,
    invented: membership.value.invented,
    duplicates: membership.value.duplicates,
    ungroundedExcerpts,
  });
}
