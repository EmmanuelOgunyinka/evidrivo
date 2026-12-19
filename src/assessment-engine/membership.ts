import {
  type RawClusterSet, type ResolvedCluster, type ResolvedMembership,
  type Result, type StudentResponse, fail, ok,
} from "./types";

/**
 * Resolves model-returned cluster membership against the real response set.
 *
 * Guarantees, in order of importance:
 *   1. Every real response appears exactly once — in a cluster or in `unclustered`.
 *   2. Identifiers the model invented are dropped and reported, never assigned.
 *   3. A response claimed by two clusters stays in the first and is reported.
 *
 * The caller MUST treat `ok: false` as a failed run and must not render
 * partial evidence from it.
 */
export function resolveMembership(
  raw: RawClusterSet,
  responses: StudentResponse[],
): Result<ResolvedMembership> {
  if (responses.length === 0) {
    return fail("completeness", "cannot resolve membership for an empty response set");
  }

  if (new Set(responses.map((r) => r.id)).size !== responses.length) {
    return fail("completeness", "input response ids are not unique");
  }

  if (!Array.isArray(raw.clusters)) {
    return fail("completeness", "malformed cluster set: clusters is not an array");
  }

  const real = new Set(responses.map((r) => r.id));
  const seen = new Set<string>();
  const invented: string[] = [];
  const duplicates: string[] = [];
  const clusters: ResolvedCluster[] = [];

  for (const cluster of raw.clusters) {
    if (!Array.isArray(cluster.members)) {
      return fail("completeness", "malformed cluster: members is not an array");
    }
    const members = [];
    for (const member of cluster.members) {
      if (!real.has(member.responseId)) {
        if (!invented.includes(member.responseId)) invented.push(member.responseId);
        continue;
      }
      if (seen.has(member.responseId)) {
        if (!duplicates.includes(member.responseId)) duplicates.push(member.responseId);
        continue;
      }
      seen.add(member.responseId);
      members.push({
        responseId: member.responseId,
        excerpt: member.excerpt,
        confidence: member.confidence,
      });
    }
    if (members.length > 0) {
      clusters.push({ label: cluster.label, description: cluster.description, members });
    }
  }

  const unclustered = responses.map((r) => r.id).filter((id) => !seen.has(id));

  const assigned = clusters.reduce((n, c) => n + c.members.length, 0);
  if (assigned + unclustered.length !== responses.length) {
    return fail(
      "completeness",
      `invariant violated: ${assigned} assigned + ${unclustered.length} unclustered != ${responses.length} responses`,
    );
  }

  return ok({ clusters, unclustered, invented, duplicates });
}
