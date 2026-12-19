import { and, desc, eq, isNull, ne } from "drizzle-orm";
import { db } from "@/db/client";
import {
  analysisRuns, checkpoints, clusterMembers, clusters, courses,
  evidenceStatuses, questions, responses, reviewEvents,
} from "@/db/schema";
import { deriveEvidenceStatus, type EvidenceStatus } from "@/assessment-engine/status";
import { recordAudit } from "./audit";

const confidenceFloor = () => Number(process.env.PROOFLOOP_CONFIDENCE_FLOOR ?? "0.6");

/**
 * Existence + ownership in one query, same "not found, never forbidden"
 * shape `assertOwnsCheckpoint` uses in checkpoints.ts. No lock: callers
 * that mutate open their own transaction and lock explicitly (see
 * `lockRunForReview` below); this helper alone is for read paths.
 */
async function assertOwnsRun(instructorId: string, runId: string): Promise<{ questionId: string }> {
  const rows = await db
    .select({ questionId: analysisRuns.questionId })
    .from(analysisRuns)
    .innerJoin(questions, eq(analysisRuns.questionId, questions.id))
    .innerJoin(checkpoints, eq(questions.checkpointId, checkpoints.id))
    .innerJoin(courses, eq(checkpoints.courseId, courses.id))
    .where(and(eq(analysisRuns.id, runId), eq(courses.instructorId, instructorId)))
    .limit(1);
  if (rows.length === 0) throw new Error("run not found");
  return rows[0];
}

async function resolveClusterRunId(clusterId: string): Promise<string> {
  // A cluster's `runId` is set at creation and never updated afterwards
  // (see analysis.ts and every mutator below), so reading it here before
  // acquiring the run's lock cannot race with anything that would change
  // which run a given cluster belongs to.
  const cluster = await db.query.clusters.findFirst({ where: eq(clusters.id, clusterId) });
  if (!cluster) throw new Error("cluster not found");
  return cluster.runId;
}

/**
 * The review-mutator equivalent of `checkpoints.ts`'s locking pattern:
 * a `SELECT ... FOR UPDATE` on the owned resource -- here the run, since
 * every cluster/member/status a review mutation touches hangs off a
 * single `analysisRuns` row -- joined against `courses` so existence and
 * ownership resolve in the same atomic step. Two review mutations against
 * the same run (e.g. a merge and a concurrent reassignment) serialise on
 * this row lock instead of interleaving.
 *
 * `fn` receives the locked transaction and must do all of its reads and
 * writes through it, never through the module-level `db` -- PGlite has a
 * single connection, so a nested `db` call from inside an open `tx` would
 * self-deadlock rather than error (see the same warning in checkpoints.ts).
 *
 * Exported so `summary.ts`'s `overrideStatus` can lock the same run
 * before its own read-check-write (F5) -- two concurrent overrides on the
 * same run now serialise on this lock instead of both reading the same
 * "before" value.
 */
export async function withLockedRun<T>(
  instructorId: string,
  runId: string,
  fn: (tx: Parameters<Parameters<typeof db.transaction>[0]>[0]) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    const locked = await tx
      .select({ id: analysisRuns.id })
      .from(analysisRuns)
      .innerJoin(questions, eq(analysisRuns.questionId, questions.id))
      .innerJoin(checkpoints, eq(questions.checkpointId, checkpoints.id))
      .innerJoin(courses, eq(checkpoints.courseId, courses.id))
      .where(and(eq(analysisRuns.id, runId), eq(courses.instructorId, instructorId)))
      .for("update", { of: analysisRuns })
      .limit(1);
    if (locked.length === 0) throw new Error("run not found");
    return fn(tx);
  });
}

/**
 * The most recent prior succeeded run of the same question that carries
 * an instructor-sourced status for this participant and objective (F4).
 *
 * Scoped to the same question -- not merely the same objective -- because
 * the rationale for carrying anything forward at all is that a rerun
 * reclusters the *same unchanged responses*. A different question that
 * happens to map to the same objective is a different set of responses;
 * an override recorded against it says nothing about this one.
 */
async function findCarryForwardOverride(
  questionId: string,
  participantId: string,
  objectiveId: string,
  excludeRunId: string,
): Promise<{ status: EvidenceStatus; fromRunId: string } | null> {
  const rows = await db
    .select({ status: evidenceStatuses.status, runId: evidenceStatuses.runId })
    .from(evidenceStatuses)
    .innerJoin(analysisRuns, eq(evidenceStatuses.runId, analysisRuns.id))
    .where(and(
      eq(analysisRuns.questionId, questionId),
      eq(analysisRuns.state, "succeeded"),
      ne(evidenceStatuses.runId, excludeRunId),
      eq(evidenceStatuses.participantId, participantId),
      eq(evidenceStatuses.objectiveId, objectiveId),
      eq(evidenceStatuses.source, "instructor"),
    ))
    .orderBy(desc(analysisRuns.completedAt))
    .limit(1);
  if (rows.length === 0) return null;
  return { status: rows[0].status, fromRunId: rows[0].runId };
}

/**
 * Recomputes every participant-objective status for a run.
 *
 * Takes no model output. Reads only the human review state of each
 * cluster and the instructor's chosen status. An existing row whose
 * source is "instructor" is never touched.
 *
 * F4: a run id is never reused -- a rerun of the same question always
 * materialises a brand new run's rows from nothing. Before deriving a
 * fresh (necessarily `review_required`-leaning) status for a row this
 * run has never seen, check whether the most recent prior succeeded run
 * of the *same question* recorded an instructor override for this exact
 * participant and objective, and if so carry it forward as-is, still
 * `source: "instructor"`. An override is a statement about a
 * participant's evidence for an objective, not about a particular
 * cluster -- it must survive a re-cluster of the same responses it was
 * made about. Returns how many statuses were carried, so a caller can
 * surface that to the instructor.
 */
export async function materialiseStatuses(runId: string): Promise<number> {
  const run = await db.query.analysisRuns.findFirst({ where: eq(analysisRuns.id, runId) });
  if (!run) throw new Error("run not found");

  const question = await db.query.questions.findFirst({ where: eq(questions.id, run.questionId) });
  if (!question?.objectiveId) return 0;
  const objectiveId = question.objectiveId;

  const members = await db.select().from(clusterMembers).where(eq(clusterMembers.runId, runId));
  const clusterRows = await db.select().from(clusters).where(eq(clusters.runId, runId));
  const clusterById = new Map(clusterRows.map((c) => [c.id, c]));
  const floor = confidenceFloor();

  let carriedCount = 0;

  for (const member of members) {
    const response = await db.query.responses.findFirst({
      where: eq(responses.id, member.responseId),
    });
    if (!response) continue;

    const existing = await db.query.evidenceStatuses.findFirst({
      where: and(
        eq(evidenceStatuses.runId, runId),
        eq(evidenceStatuses.participantId, response.participantId),
        eq(evidenceStatuses.objectiveId, objectiveId),
      ),
    });
    if (existing?.source === "instructor") continue;

    if (!existing) {
      const carried = await findCarryForwardOverride(
        run.questionId, response.participantId, objectiveId, runId,
      );
      if (carried) {
        await db.insert(evidenceStatuses).values({
          runId, participantId: response.participantId,
          objectiveId, status: carried.status, source: "instructor",
        });
        await db.insert(reviewEvents).values({
          instructorId: null, runId, participantId: response.participantId,
          action: "status.carried_forward",
          priorValue: { fromRunId: carried.fromRunId },
          newValue: { status: carried.status },
        });
        carriedCount += 1;
        continue;
      }
    }

    const cluster = member.clusterId ? clusterById.get(member.clusterId) : null;
    const status = deriveEvidenceStatus({
      runFailed: run.state === "failed",
      isUnclustered: member.clusterId === null,
      clusterState: cluster?.state ?? "unreviewed",
      confirmedStatus: (cluster?.confirmedStatus as EvidenceStatus | null) ?? null,
      memberConfidence: member.confidence,
      confidenceFloor: floor,
      instructorOverride: null,
    });

    if (existing) {
      await db.update(evidenceStatuses)
        .set({ status, source: "derived", updatedAt: new Date() })
        .where(eq(evidenceStatuses.id, existing.id));
    } else {
      await db.insert(evidenceStatuses).values({
        runId, participantId: response.participantId,
        objectiveId, status, source: "derived",
      });
    }
  }

  if (carriedCount > 0) {
    // Ids, counts, and an enum-shaped action only -- no free text, per
    // the audit-metadata rule. `recordAudit` runs after every write above
    // has completed (this function is never called from inside an open
    // `db.transaction`), on the plain `db`.
    await recordAudit({
      actorType: "system", action: "status.carried_forward",
      subjectType: "analysis_run", subjectId: runId,
      metadata: { objectiveId, carriedCount },
    });
  }

  return carriedCount;
}

export async function confirmCluster(input: {
  instructorId: string; clusterId: string; label: string; status: EvidenceStatus;
}): Promise<void> {
  const runId = await resolveClusterRunId(input.clusterId);

  await withLockedRun(input.instructorId, runId, async (tx) => {
    const before = await tx.query.clusters.findFirst({ where: eq(clusters.id, input.clusterId) });
    if (!before) throw new Error("cluster not found");

    await tx.update(clusters).set({
      instructorLabel: input.label,
      state: "confirmed",
      confirmedStatus: input.status,
      confirmedBy: input.instructorId,
      confirmedAt: new Date(),
    }).where(eq(clusters.id, input.clusterId));

    await tx.insert(reviewEvents).values({
      instructorId: input.instructorId, runId, clusterId: input.clusterId,
      action: "cluster.confirmed",
      priorValue: { state: before.state, confirmedStatus: before.confirmedStatus },
      newValue: { state: "confirmed", status: input.status },
    });
  });

  await materialiseStatuses(runId);
}

export async function rejectCluster(instructorId: string, clusterId: string): Promise<void> {
  const runId = await resolveClusterRunId(clusterId);

  await withLockedRun(instructorId, runId, async (tx) => {
    const before = await tx.query.clusters.findFirst({ where: eq(clusters.id, clusterId) });
    if (!before) throw new Error("cluster not found");

    await tx.update(clusters)
      .set({ state: "rejected", confirmedStatus: null, confirmedAt: null })
      .where(eq(clusters.id, clusterId));

    await tx.insert(reviewEvents).values({
      instructorId, runId, clusterId, action: "cluster.rejected",
      priorValue: { state: before.state, confirmedStatus: before.confirmedStatus },
      newValue: { state: "rejected" },
    });
  });

  await materialiseStatuses(runId);
}

export async function splitCluster(input: {
  instructorId: string; clusterId: string; responseIds: string[]; newLabel: string;
}): Promise<string> {
  const runId = await resolveClusterRunId(input.clusterId);

  const newClusterId = await withLockedRun(input.instructorId, runId, async (tx) => {
    const source = await tx.query.clusters.findFirst({ where: eq(clusters.id, input.clusterId) });
    if (!source) throw new Error("cluster not found");

    const [created] = await tx.insert(clusters).values({
      runId,
      modelLabel: source.modelLabel,
      modelDescription: source.modelDescription,
      instructorLabel: input.newLabel,
      state: "unreviewed",
    }).returning();

    for (const responseId of input.responseIds) {
      await tx.update(clusterMembers)
        .set({ clusterId: created.id, reassignedByInstructor: true })
        .where(and(
          eq(clusterMembers.runId, runId),
          eq(clusterMembers.responseId, responseId),
          // A "split" moves members OUT of the named source cluster only
          // -- without this clause the update matches by responseId alone
          // and could pull a member from an unrelated cluster, or from
          // the unclustered bucket, into what's presented as a split of
          // `input.clusterId` (minor finding, review.ts:199-203).
          eq(clusterMembers.clusterId, input.clusterId),
        ));
    }

    // The source cluster's membership just changed underneath whatever
    // judgment was made about it -- reset it exactly like the new
    // cluster it spawned, so a confirmed status never survives attached
    // to a grouping that no longer describes what it described when it
    // was confirmed (F2).
    await tx.update(clusters)
      .set({ state: "unreviewed", confirmedStatus: null, confirmedAt: null })
      .where(eq(clusters.id, input.clusterId));

    await tx.insert(reviewEvents).values({
      instructorId: input.instructorId, runId, clusterId: input.clusterId,
      action: "cluster.split",
      newValue: { newClusterId: created.id, movedCount: input.responseIds.length },
    });

    return created.id;
  });

  await materialiseStatuses(runId);
  return newClusterId;
}

export async function mergeClusters(input: {
  instructorId: string; sourceClusterId: string; targetClusterId: string;
}): Promise<void> {
  const runId = await resolveClusterRunId(input.sourceClusterId);

  await withLockedRun(input.instructorId, runId, async (tx) => {
    const target = await tx.query.clusters.findFirst({ where: eq(clusters.id, input.targetClusterId) });
    // Both clusters must hang off the run this lock was taken for -- a
    // targetClusterId from a different run is exactly as invalid as one
    // that doesn't exist, and gets the same "not found" shape (I5).
    if (!target || target.runId !== runId) throw new Error("cluster not found");

    await tx.update(clusterMembers)
      .set({ clusterId: input.targetClusterId, reassignedByInstructor: true })
      .where(eq(clusterMembers.clusterId, input.sourceClusterId));

    // A merged cluster is a different cluster. It needs confirming again.
    await tx.update(clusters)
      .set({ state: "unreviewed", confirmedStatus: null, confirmedAt: null })
      .where(eq(clusters.id, input.targetClusterId));

    await tx.delete(clusters).where(eq(clusters.id, input.sourceClusterId));

    await tx.insert(reviewEvents).values({
      instructorId: input.instructorId, runId, clusterId: input.targetClusterId,
      action: "cluster.merged", newValue: { from: input.sourceClusterId },
    });
  });

  await materialiseStatuses(runId);
}

export async function reassignMember(input: {
  instructorId: string; runId: string; responseId: string; toClusterId: string | null;
}): Promise<void> {
  await withLockedRun(input.instructorId, input.runId, async (tx) => {
    // C2: `withLockedRun` above only proves `input.instructorId` owns
    // `input.runId` -- it says nothing about whether `toClusterId`
    // belongs to that run. Exactly the same check `mergeClusters` already
    // applies to its target: a `toClusterId` from a different run (an
    // attacker's own run pointed at another instructor's cluster
    // included) is exactly as invalid as one that doesn't exist, and
    // gets the same "not found" shape (I5) rather than silently
    // resetting a cluster this lock was never taken for.
    if (input.toClusterId !== null) {
      const target = await tx.query.clusters.findFirst({ where: eq(clusters.id, input.toClusterId) });
      if (!target || target.runId !== input.runId) throw new Error("cluster not found");
    }

    // I3: read which cluster this member is leaving before moving it, so
    // that cluster can be reset the same way `splitCluster` resets its
    // source and `mergeClusters` resets its target. Read before the
    // write below so this reflects the member's cluster before this
    // reassignment, not after.
    const before = await tx.query.clusterMembers.findFirst({
      where: and(
        eq(clusterMembers.runId, input.runId),
        eq(clusterMembers.responseId, input.responseId),
      ),
    });
    const fromClusterId = before?.clusterId ?? null;

    await tx.update(clusterMembers)
      .set({ clusterId: input.toClusterId, reassignedByInstructor: true })
      .where(and(
        eq(clusterMembers.runId, input.runId),
        eq(clusterMembers.responseId, input.responseId),
      ));

    if (input.toClusterId !== null) {
      // F1: a cluster that just gained a member by reassignment is a
      // different grouping than whatever a human last reviewed under
      // that id -- exactly the same reasoning `mergeClusters` already
      // applies to its target. Without this, moving a member into an
      // already-`confirmed` cluster attaches that cluster's
      // `confirmedStatus` to a response no human ever reviewed under
      // this grouping.
      await tx.update(clusters)
        .set({ state: "unreviewed", confirmedStatus: null, confirmedAt: null })
        .where(eq(clusters.id, input.toClusterId));
    }

    // I3: the cluster this member just left is, symmetrically, no longer
    // the grouping a human reviewed either -- it lost a member. Skip this
    // when the member didn't actually leave a cluster (was already
    // unclustered, or "moved" to the same cluster it was already in), so
    // a no-op reassignment doesn't spuriously unconfirm anything.
    if (fromClusterId !== null && fromClusterId !== input.toClusterId) {
      await tx.update(clusters)
        .set({ state: "unreviewed", confirmedStatus: null, confirmedAt: null })
        .where(eq(clusters.id, fromClusterId));
    }

    await tx.insert(reviewEvents).values({
      instructorId: input.instructorId, runId: input.runId,
      clusterId: input.toClusterId, action: "member.reassigned",
      newValue: { toClusterId: input.toClusterId, fromClusterId },
    });
  });

  await materialiseStatuses(input.runId);
}

export async function markRunReviewed(
  instructorId: string,
  runId: string,
  opts: { dismissUnclustered?: boolean } = {},
): Promise<void> {
  const unclusteredCount = await withLockedRun(instructorId, runId, async (tx) => {
    const unclustered = await tx.select().from(clusterMembers)
      .where(and(eq(clusterMembers.runId, runId), isNull(clusterMembers.clusterId)));

    if (unclustered.length > 0 && !opts.dismissUnclustered) {
      throw new Error(
        `${unclustered.length} responses are still unclustered — place them or dismiss the bucket explicitly`,
      );
    }

    await tx.update(analysisRuns).set({ reviewedAt: new Date() }).where(eq(analysisRuns.id, runId));
    return unclustered.length;
  });

  await recordAudit({
    actorType: "instructor", actorId: instructorId, action: "run.reviewed",
    subjectType: "analysis_run", subjectId: runId,
    metadata: { dismissedUnclustered: unclusteredCount },
  });
}

// --- Read path for the review screen --------------------------------

export interface ReviewMember {
  memberId: string;
  responseId: string;
  responseText: string;
  excerpt: string | null;
  confidence: number;
  reassignedByInstructor: boolean;
}

export interface ReviewCluster {
  id: string;
  modelLabel: string;
  modelDescription: string;
  instructorLabel: string | null;
  state: "unreviewed" | "confirmed" | "rejected";
  confirmedStatus: EvidenceStatus | null;
  members: ReviewMember[];
}

export interface RunForReview {
  runId: string;
  questionId: string;
  /** Lets the review screen link back to its checkpoint; null only if the question row is missing. */
  checkpointId: string | null;
  questionText: string;
  reviewedAt: Date | null;
  clusters: ReviewCluster[];
  unclustered: ReviewMember[];
  // F4: how many participant-objective statuses on this run were carried
  // forward from an instructor override on a prior run of this same
  // question, rather than freshly derived or set on this run directly.
  carriedOverrideCount: number;
}

/**
 * Loads everything the review screen renders: every cluster (confirmed,
 * rejected, or still unreviewed) with its members, each member's excerpt
 * and full response text, and the unclustered bucket.
 *
 * Decision 2: review screens load `state = "succeeded"` runs only. A
 * `pending` or `failed` run has nothing a human can review yet -- it
 * fails the same "not found" way a cross-instructor run would, rather
 * than exposing a distinct error that would let a caller probe run state
 * for a run it does not own.
 */
export async function loadRunForReview(instructorId: string, runId: string): Promise<RunForReview> {
  await assertOwnsRun(instructorId, runId);

  const run = await db.query.analysisRuns.findFirst({ where: eq(analysisRuns.id, runId) });
  if (!run || run.state !== "succeeded") throw new Error("run not found");

  const question = await db.query.questions.findFirst({ where: eq(questions.id, run.questionId) });

  const clusterRows = await db.select().from(clusters).where(eq(clusters.runId, runId));
  const memberRows = await db
    .select({ member: clusterMembers, responseText: responses.text })
    .from(clusterMembers)
    .innerJoin(responses, eq(clusterMembers.responseId, responses.id))
    .where(eq(clusterMembers.runId, runId));

  const membersByCluster = new Map<string, ReviewMember[]>();
  const unclustered: ReviewMember[] = [];

  for (const row of memberRows) {
    const entry: ReviewMember = {
      memberId: row.member.id,
      responseId: row.member.responseId,
      responseText: row.responseText,
      excerpt: row.member.excerpt,
      confidence: row.member.confidence,
      reassignedByInstructor: row.member.reassignedByInstructor,
    };
    if (row.member.clusterId === null) {
      unclustered.push(entry);
    } else {
      const list = membersByCluster.get(row.member.clusterId) ?? [];
      list.push(entry);
      membersByCluster.set(row.member.clusterId, list);
    }
  }

  const carriedEvents = await db.select().from(reviewEvents)
    .where(and(eq(reviewEvents.runId, runId), eq(reviewEvents.action, "status.carried_forward")));

  return {
    runId,
    questionId: run.questionId,
    checkpointId: question?.checkpointId ?? null,
    questionText: question?.text ?? "",
    reviewedAt: run.reviewedAt,
    clusters: clusterRows.map((c) => ({
      id: c.id,
      modelLabel: c.modelLabel,
      modelDescription: c.modelDescription,
      instructorLabel: c.instructorLabel,
      state: c.state,
      confirmedStatus: c.confirmedStatus as EvidenceStatus | null,
      members: membersByCluster.get(c.id) ?? [],
    })),
    unclustered,
    carriedOverrideCount: carriedEvents.length,
  };
}
