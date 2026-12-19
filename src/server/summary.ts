import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import {
  analysisRuns, checkpoints, clusterMembers, clusters, courses,
  evidenceStatuses, objectives, participants, questions, responses, reviewEvents,
} from "@/db/schema";
import type { EvidenceStatus } from "@/assessment-engine/status";
import { assertOwnsCheckpoint } from "./checkpoints";
import { withLockedRun } from "./review";
import { recordAudit } from "./audit";

const EMPTY_COUNTS: Record<EvidenceStatus, number> = {
  sufficient: 0, mixed: 0, insufficient: 0, review_required: 0,
};

/**
 * F3 policy: when several questions map to one objective, several
 * `evidence_statuses` rows exist for the same (participant, objective)
 * pair -- one per contributing run. There is no natural "the" status in
 * that case, so this is the explicit, stated rule: the objective takes
 * the MOST CAUTIOUS status across those rows, in this precedence (most
 * cautious first):
 *
 *   review_required > insufficient > mixed > sufficient
 *
 * An objective is reported `sufficient` only when every question mapped
 * to it showed sufficient evidence; a single `review_required` row is
 * enough to make the whole objective `review_required`. This is
 * deterministic (independent of row insertion order or which row a
 * query happens to return first) and errs toward flagging a participant
 * for human review rather than silently letting an older or weaker
 * result win.
 */
const CAUTION_PRECEDENCE: EvidenceStatus[] = [
  "review_required", "insufficient", "mixed", "sufficient",
];

function mostCautiousStatus(statuses: EvidenceStatus[]): EvidenceStatus {
  for (const candidate of CAUTION_PRECEDENCE) {
    if (statuses.includes(candidate)) return candidate;
  }
  return "review_required";
}

/**
 * Existence + ownership in one query, same "not found, never forbidden"
 * shape every other instructor-facing read uses (I5).
 */
async function assertOwnsParticipant(
  instructorId: string,
  participantId: string,
): Promise<{ checkpointId: string }> {
  const rows = await db
    .select({ checkpointId: participants.checkpointId })
    .from(participants)
    .innerJoin(checkpoints, eq(participants.checkpointId, checkpoints.id))
    .innerJoin(courses, eq(checkpoints.courseId, courses.id))
    .where(and(eq(participants.id, participantId), eq(courses.instructorId, instructorId)))
    .limit(1);
  if (rows.length === 0) throw new Error("participant not found");
  return rows[0];
}

/**
 * For every question in a checkpoint, its most recently completed
 * `succeeded` run -- never `pending` or `failed` (decision 2). A question
 * with no succeeded run yet is simply absent from the map; callers treat
 * that as "no evidence" (`review_required`), not as a reason to fail.
 */
async function latestSucceededRunByQuestion(
  questionIds: string[],
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  for (const questionId of questionIds) {
    const rows = await db
      .select({ id: analysisRuns.id })
      .from(analysisRuns)
      .where(and(eq(analysisRuns.questionId, questionId), eq(analysisRuns.state, "succeeded")))
      .orderBy(desc(analysisRuns.completedAt))
      .limit(1);
    if (rows.length > 0) map.set(questionId, rows[0].id);
  }
  return map;
}

/**
 * One row per objective, tallying every participant in the checkpoint
 * exactly once. Several questions can map to the same objective, and
 * each analysis run over a question writes its own `evidence_statuses`
 * rows -- scoping to the single latest succeeded run per question (never
 * every run ever executed) is what keeps a re-run from double-counting a
 * participant and pushing a total past the participant count (decision
 * 3; the "never ranking them" test above asserts this directly).
 *
 * Returns no per-student breakdown and no aggregate score: only counts
 * per objective, and a list of instructor-confirmed misconceptions
 * ordered by how many responses landed in each. A model-unreviewed or
 * rejected cluster names nothing here -- only a human-confirmed label is
 * a "misconception" worth summarising.
 */
export async function classSummary(
  instructorId: string,
  checkpointId: string,
): Promise<{
  objectives: { id: string; text: string; counts: Record<EvidenceStatus, number> }[];
  misconceptions: { label: string; memberCount: number }[];
}> {
  await assertOwnsCheckpoint(instructorId, checkpointId);

  const objectiveRows = await db.select().from(objectives)
    .where(eq(objectives.checkpointId, checkpointId));
  const questionRows = await db.select().from(questions)
    .where(eq(questions.checkpointId, checkpointId));
  const participantRows = await db.select().from(participants)
    .where(eq(participants.checkpointId, checkpointId));

  const latestRunByQuestion = await latestSucceededRunByQuestion(questionRows.map((q) => q.id));

  const objectivesOut: { id: string; text: string; counts: Record<EvidenceStatus, number> }[] = [];

  for (const objective of objectiveRows) {
    const counts: Record<EvidenceStatus, number> = { ...EMPTY_COUNTS };

    const runIds = questionRows
      .filter((q) => q.objectiveId === objective.id)
      .map((q) => latestRunByQuestion.get(q.id))
      .filter((id): id is string => id !== undefined);

    for (const participant of participantRows) {
      let status: EvidenceStatus = "review_required";
      if (runIds.length > 0) {
        // findMany, not findFirst -- several questions mapped to this
        // objective can each contribute their own row for this
        // participant, and F3's precedence policy needs all of them,
        // not whichever one the engine happened to return first.
        const rows = await db.query.evidenceStatuses.findMany({
          where: and(
            eq(evidenceStatuses.participantId, participant.id),
            eq(evidenceStatuses.objectiveId, objective.id),
            inArray(evidenceStatuses.runId, runIds),
          ),
        });
        if (rows.length > 0) status = mostCautiousStatus(rows.map((r) => r.status));
      }
      counts[status] += 1;
    }

    objectivesOut.push({ id: objective.id, text: objective.text, counts });
  }

  const misconceptions: { label: string; memberCount: number }[] = [];
  for (const runId of new Set(latestRunByQuestion.values())) {
    const confirmedClusters = await db.select().from(clusters)
      .where(and(eq(clusters.runId, runId), eq(clusters.state, "confirmed")));
    for (const cluster of confirmedClusters) {
      const memberRows = await db.select().from(clusterMembers)
        .where(eq(clusterMembers.clusterId, cluster.id));
      misconceptions.push({
        label: cluster.instructorLabel ?? cluster.modelLabel,
        memberCount: memberRows.length,
      });
    }
  }
  misconceptions.sort((a, b) => b.memberCount - a.memberCount);

  return { objectives: objectivesOut, misconceptions };
}

export interface ParticipantResponseDetail {
  questionId: string;
  questionText: string;
  responseText: string;
  objectiveId: string | null;
  clusterLabel: string | null;
  excerpt: string | null;
  status: EvidenceStatus;
  // The run an override for this response's status must be scoped to.
  // Null when the question has no succeeded run yet -- an override has
  // nothing to attach to in that case.
  runId: string | null;
}

/**
 * The pseudonym, their responses, which cluster each landed in (against
 * the latest succeeded run for that question), the grounded excerpt, and
 * the current status per objective. Never a name -- `participants.label`
 * is the only identity ProofLoop stores, and the return shape below
 * carries nothing else from that row.
 */
export async function participantDetail(
  instructorId: string,
  participantId: string,
): Promise<{
  participant: { id: string; label: string; submittedAt: Date | null };
  responses: ParticipantResponseDetail[];
}> {
  await assertOwnsParticipant(instructorId, participantId);

  const participant = await db.query.participants.findFirst({
    where: eq(participants.id, participantId),
  });
  if (!participant) throw new Error("participant not found");

  const responseRows = await db.select().from(responses)
    .where(eq(responses.participantId, participantId));

  const details: ParticipantResponseDetail[] = [];
  for (const response of responseRows) {
    const question = await db.query.questions.findFirst({
      where: eq(questions.id, response.questionId),
    });

    const [latestRun] = await db.select().from(analysisRuns)
      .where(and(eq(analysisRuns.questionId, response.questionId), eq(analysisRuns.state, "succeeded")))
      .orderBy(desc(analysisRuns.completedAt))
      .limit(1);

    let clusterLabel: string | null = null;
    let excerpt: string | null = null;
    let status: EvidenceStatus = "review_required";

    if (latestRun) {
      const member = await db.query.clusterMembers.findFirst({
        where: and(
          eq(clusterMembers.runId, latestRun.id),
          eq(clusterMembers.responseId, response.id),
        ),
      });
      if (member) {
        excerpt = member.excerpt;
        if (member.clusterId) {
          const cluster = await db.query.clusters.findFirst({
            where: eq(clusters.id, member.clusterId),
          });
          clusterLabel = cluster ? cluster.instructorLabel ?? cluster.modelLabel : null;
        }
      }

      if (question?.objectiveId) {
        const statusRow = await db.query.evidenceStatuses.findFirst({
          where: and(
            eq(evidenceStatuses.runId, latestRun.id),
            eq(evidenceStatuses.participantId, participantId),
            eq(evidenceStatuses.objectiveId, question.objectiveId),
          ),
        });
        if (statusRow) status = statusRow.status;
      }
    }

    details.push({
      questionId: response.questionId,
      questionText: question?.text ?? "",
      responseText: response.text,
      objectiveId: question?.objectiveId ?? null,
      clusterLabel,
      excerpt,
      status,
      runId: latestRun?.id ?? null,
    });
  }

  return {
    participant: { id: participant.id, label: participant.label, submittedAt: participant.submittedAt },
    responses: details,
  };
}

/**
 * The one place a status can become something other than what
 * `materialiseStatuses` derived: an instructor looked at a specific
 * participant's response and decided the model's grouping was wrong for
 * them individually. Writes `source: "instructor"`, which
 * `materialiseStatuses` (src/server/review.ts) always skips -- the
 * override survives every later re-run of clustering on this run.
 *
 * `note` is free text and lives only in `reviewEvents.note`, never in
 * `recordAudit`'s metadata (ids, counts, and enum values only).
 *
 * F5: the read-check-write below runs inside `withLockedRun` -- the same
 * `SELECT ... FOR UPDATE` lock every `review.ts` mutator takes on the
 * run before touching anything under it. Without it, two concurrent
 * overrides on the same (run, participant, objective) both read the
 * same "before" row, both write, and the loser's `reviewEvents.priorValue`
 * records a value that was never true at the moment it wrote --
 * corrupting the exact audit trail this feature exists to keep
 * trustworthy. Locking on the run serialises them instead.
 */
export async function overrideStatus(input: {
  instructorId: string;
  participantId: string;
  objectiveId: string;
  runId: string;
  status: EvidenceStatus;
  note?: string;
}): Promise<void> {
  const { checkpointId } = await assertOwnsParticipant(input.instructorId, input.participantId);

  const rowId = await withLockedRun(input.instructorId, input.runId, async (tx) => {
    // M3: `assertOwnsParticipant` proves the participant belongs to this
    // instructor, and `withLockedRun` proves the run does too -- but
    // neither checks that the two belong to the SAME checkpoint. An
    // instructor who owns several checkpoints could otherwise override a
    // status keyed to a participant from one checkpoint but a run from
    // another of their own checkpoints, silently writing evidence for a
    // participant/objective pair that run never actually analysed.
    // Self-inflicted only (both ids must already belong to this same
    // instructor), but cheap to close with the same "not found" shape
    // every other ownership mismatch in this codebase uses.
    const runCheckpoint = await tx
      .select({ checkpointId: checkpoints.id })
      .from(analysisRuns)
      .innerJoin(questions, eq(analysisRuns.questionId, questions.id))
      .innerJoin(checkpoints, eq(questions.checkpointId, checkpoints.id))
      .where(eq(analysisRuns.id, input.runId))
      .limit(1);
    if (runCheckpoint.length === 0 || runCheckpoint[0].checkpointId !== checkpointId) {
      throw new Error("run not found");
    }

    const existing = await tx.query.evidenceStatuses.findFirst({
      where: and(
        eq(evidenceStatuses.runId, input.runId),
        eq(evidenceStatuses.participantId, input.participantId),
        eq(evidenceStatuses.objectiveId, input.objectiveId),
      ),
    });
    const priorStatus: EvidenceStatus = existing?.status ?? "review_required";

    let id: string;
    if (existing) {
      await tx.update(evidenceStatuses)
        .set({ status: input.status, source: "instructor", updatedAt: new Date() })
        .where(eq(evidenceStatuses.id, existing.id));
      id = existing.id;
    } else {
      const [inserted] = await tx.insert(evidenceStatuses).values({
        runId: input.runId, participantId: input.participantId,
        objectiveId: input.objectiveId, status: input.status, source: "instructor",
      }).returning();
      id = inserted.id;
    }

    await tx.insert(reviewEvents).values({
      instructorId: input.instructorId, runId: input.runId, participantId: input.participantId,
      action: "status.overridden",
      priorValue: { status: priorStatus },
      newValue: { status: input.status },
      note: input.note ?? null,
    });

    return id;
  });

  await recordAudit({
    actorType: "instructor", actorId: input.instructorId, action: "status.overridden",
    subjectType: "evidence_status", subjectId: rowId,
    metadata: { participantId: input.participantId, objectiveId: input.objectiveId, status: input.status },
  });
}
