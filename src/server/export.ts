import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import {
  analysisRuns, clusterMembers, clusters,
  evidenceStatuses, participants, questions, responses,
} from "@/db/schema";
import { assertOwnsCheckpoint } from "./checkpoints";
import { latestConsentSubquery } from "./consent";
import { recordAudit } from "./audit";

// I4: a cell opening with any of these is read as a formula, not literal
// text, by Excel and Google Sheets -- `=`, `+`, and `-` start a formula
// directly; `@` starts one in older Excel versions; a leading tab or CR
// can smuggle a formula-starting character past a naive check that only
// looks at the first visible character. `response_text` is entirely
// student-controlled and both CSVs this module produces are meant to be
// opened in exactly those applications.
const FORMULA_TRIGGER = /^[=+\-@\t\r]/;

function csvEscape(value: unknown): string {
  let text = value === null || value === undefined ? "" : String(value);
  // The standard OWASP CSV-injection mitigation: a leading single quote
  // forces every spreadsheet application to render the cell as text
  // instead of evaluating it, while leaving what a plain CSV reader (or a
  // human diffing the file) sees as the value unchanged in substance.
  if (FORMULA_TRIGGER.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function toCsv(header: string[], rows: unknown[][]): string {
  return [header.join(","), ...rows.map((r) => r.map(csvEscape).join(","))].join("\n");
}

/**
 * The same "latest succeeded run per question" scoping `src/server/summary.ts`
 * uses (see its private `latestSucceededRunByQuestion`). That helper is not
 * exported and summary.ts is frozen for this project phase, so it is
 * reimplemented here rather than imported. Keep this in sync with
 * summary.ts's scoping policy if that policy ever changes: a question's
 * "current" evidence is always its most recently completed `succeeded` run,
 * never `pending`/`failed`, and never every run ever executed.
 */
async function latestSucceededRunIdsByQuestion(questionIds: string[]): Promise<Map<string, string>> {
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

interface MatrixRow {
  participantId: string;
  participantLabel: string;
  responseId: string;
  responseText: string;
  questionId: string;
  questionKind: string;
  objectiveId: string | null;
}

/** Every submitted response in the checkpoint. No consent gate. */
async function ungatedResponseMatrix(checkpointId: string): Promise<MatrixRow[]> {
  return db
    .select({
      participantId: participants.id,
      participantLabel: participants.label,
      responseId: responses.id,
      responseText: responses.text,
      questionId: questions.id,
      questionKind: questions.kind,
      objectiveId: questions.objectiveId,
    })
    .from(responses)
    .innerJoin(participants, eq(responses.participantId, participants.id))
    .innerJoin(questions, eq(responses.questionId, questions.id))
    .where(eq(participants.checkpointId, checkpointId));
}

/**
 * THE CONSENT GATE. `consent_events` has no uniqueness constraint on
 * `participantId` -- a participant can reload their link before
 * submitting and record a second consent decision (see
 * `src/app/c/[token]/flow.tsx` and `submitResponses`'s own latest-wins
 * evaluation in `src/server/participants.ts`), and only their most
 * recent decision is the one they actually meant. Joining directly
 * against `consentEvents` on "any row with `researchConsent = true`"
 * would let a participant's *reversed* research consent (yes, then a
 * reload where they leave it unticked) still satisfy the join on the
 * strength of the row they no longer stand behind -- and would also
 * duplicate a participant who happens to have two `true` rows.
 *
 * `latestConsent` (M1: `latestConsentSubquery` from `src/server/consent.ts`
 * -- the one shared implementation of "latest consent wins", also used by
 * `submitResponses` in `src/server/participants.ts`) is a
 * `DISTINCT ON (participant_id)` subquery -- one row per participant, the
 * one with the greatest `recorded_at` (ties broken deterministically by
 * `id`) -- so both problems are fixed at the same root: the inner join
 * below can only ever match a participant's single, final consent
 * decision. Filtering that on `researchConsent = true` is what makes a
 * non-consenting participant's data structurally impossible to select
 * here -- there is no `where` clause anywhere that filters them out
 * after the fact; they are simply never joined in. Do not relax this to
 * a left join, and do not add a second query path that reads research
 * data by any other route: every research-facing export (`researchRows`,
 * `researchCsv`, and anything built on top of them later) must go
 * through this function.
 */
async function consentGatedResponseMatrix(checkpointId: string): Promise<MatrixRow[]> {
  const latestConsent = latestConsentSubquery();

  return db
    .select({
      participantId: participants.id,
      participantLabel: participants.label,
      responseId: responses.id,
      responseText: responses.text,
      questionId: questions.id,
      questionKind: questions.kind,
      objectiveId: questions.objectiveId,
    })
    .from(responses)
    .innerJoin(participants, eq(responses.participantId, participants.id))
    .innerJoin(questions, eq(responses.questionId, questions.id))
    .innerJoin(latestConsent, and(
      eq(latestConsent.participantId, participants.id),
      eq(latestConsent.researchConsent, true),
    ))
    .where(eq(participants.checkpointId, checkpointId));
}

interface EnrichedRow extends MatrixRow {
  clusterLabel: string | null;
  clusterState: string | null;
  confidence: number;
  status: string;
  statusSource: string;
}

/**
 * Attaches each response's cluster (if any) and evidence status, all via
 * batched, non-fanning lookups keyed by id -- never a join on
 * `evidenceStatuses` by `participantId` alone, which multiplies rows
 * (one per run per objective a participant has ever had) instead of
 * picking the single row that scores this response's question. The
 * status attached to a response is always read from the same
 * (latest-succeeded-run-for-this-question, this participant, this
 * question's objective) triple that `evidenceStatuses.onePerRun`
 * guarantees is unique.
 */
async function enrichWithClusterAndStatus(rows: MatrixRow[]): Promise<EnrichedRow[]> {
  if (rows.length === 0) return [];

  const questionIds = [...new Set(rows.map((r) => r.questionId))];
  const runByQuestion = await latestSucceededRunIdsByQuestion(questionIds);
  const relevantRunIds = [...new Set(runByQuestion.values())];

  const responseIds = rows.map((r) => r.responseId);
  const memberRows = relevantRunIds.length === 0 ? [] : await db
    .select({
      responseId: clusterMembers.responseId,
      clusterId: clusterMembers.clusterId,
      confidence: clusterMembers.confidence,
    })
    .from(clusterMembers)
    .where(and(
      inArray(clusterMembers.runId, relevantRunIds),
      inArray(clusterMembers.responseId, responseIds),
    ));
  const memberByResponse = new Map(memberRows.map((m) => [m.responseId, m]));

  const clusterIds = [...new Set(
    memberRows.map((m) => m.clusterId).filter((id): id is string => id !== null),
  )];
  const clusterRows = clusterIds.length === 0 ? [] : await db
    .select({
      id: clusters.id, instructorLabel: clusters.instructorLabel,
      modelLabel: clusters.modelLabel, state: clusters.state,
    })
    .from(clusters)
    .where(inArray(clusters.id, clusterIds));
  const clusterById = new Map(clusterRows.map((c) => [c.id, c]));

  const objectiveIds = [...new Set(
    rows.map((r) => r.objectiveId).filter((id): id is string => id !== null),
  )];
  const participantIds = [...new Set(rows.map((r) => r.participantId))];
  const statusRows = relevantRunIds.length === 0 || objectiveIds.length === 0 ? [] : await db
    .select({
      runId: evidenceStatuses.runId,
      participantId: evidenceStatuses.participantId,
      objectiveId: evidenceStatuses.objectiveId,
      status: evidenceStatuses.status,
      source: evidenceStatuses.source,
    })
    .from(evidenceStatuses)
    .where(and(
      inArray(evidenceStatuses.runId, relevantRunIds),
      inArray(evidenceStatuses.participantId, participantIds),
      inArray(evidenceStatuses.objectiveId, objectiveIds),
    ));
  const statusByKey = new Map(
    statusRows.map((s) => [`${s.runId}:${s.participantId}:${s.objectiveId}`, s]),
  );

  return rows.map((r) => {
    const member = memberByResponse.get(r.responseId);
    const cluster = member?.clusterId ? clusterById.get(member.clusterId) : undefined;
    const runId = runByQuestion.get(r.questionId);
    const statusRow = r.objectiveId && runId
      ? statusByKey.get(`${runId}:${r.participantId}:${r.objectiveId}`)
      : undefined;

    return {
      ...r,
      clusterLabel: cluster ? cluster.instructorLabel ?? cluster.modelLabel : null,
      clusterState: cluster?.state ?? null,
      confidence: member?.confidence ?? 0,
      status: statusRow?.status ?? "review_required",
      statusSource: statusRow?.source ?? "derived",
    };
  });
}

export interface ResearchRow {
  participantId: string;
  questionKind: string;
  responseText: string;
  clusterLabel: string | null;
  clusterState: string | null;
  confidence: number;
  status: string;
  statusSource: string;
}

/**
 * The ONLY query path that returns research data.
 *
 * C1: there is no instructor-facing route that calls this. It exists
 * solely for the ProofLoop operator to run, from a one-off script
 * against the production database (the same pattern `docs/runbook.md`
 * documents for `runAnalysis` and `purgeParticipant`), to evaluate
 * clustering quality against blinded faculty labels -- never to hand an
 * instructor a second export of their own course. An instructor CSV
 * (`instructorCsv`, below) and this research CSV both carry verbatim
 * `response_text` for the same checkpoint; if an instructor could
 * download both, sorting each by `response_text` and joining them would
 * reveal exactly which participants are absent from the research export
 * -- i.e. exactly who declined research consent, which spec sec. 10.2
 * and the consent copy (`src/content/consent-v1.ts`) both promise never
 * happens. Keeping this path reachable only by an operator running a
 * script, never by an HTTP route an instructor's session can hit, is
 * what keeps that promise structurally true rather than merely policy.
 *
 * `consentGatedResponseMatrix`'s inner join on `consentEvents` with
 * `researchConsent = true` is what makes the consent gate structural: a
 * participant who never gave research consent (or never consented at
 * all) cannot appear in the result set, full stop. There is no second
 * research query anywhere in this module, and this join must never be
 * relaxed to a left join "just to see the totals" -- doing so would
 * let a non-consenting participant's responses leak into a de-identified
 * research export.
 */
export async function researchRows(
  instructorId: string,
  checkpointId: string,
): Promise<ResearchRow[]> {
  await assertOwnsCheckpoint(instructorId, checkpointId);

  const matrix = await consentGatedResponseMatrix(checkpointId);
  const enriched = await enrichWithClusterAndStatus(matrix);

  return enriched.map((r) => ({
    participantId: r.participantId,
    questionKind: r.questionKind,
    responseText: r.responseText,
    clusterLabel: r.clusterLabel,
    clusterState: r.clusterState,
    confidence: r.confidence,
    status: r.status,
    statusSource: r.statusSource,
  }));
}

export async function researchCsv(instructorId: string, checkpointId: string): Promise<string> {
  const rows = await researchRows(instructorId, checkpointId);

  await recordAudit({
    actorType: "instructor", actorId: instructorId, action: "export.research",
    subjectType: "checkpoint", subjectId: checkpointId, metadata: { rowCount: rows.length },
  });

  // No participant_label and no participantId column. A de-identified
  // export must not carry the key the instructor uses to rejoin their
  // roster -- `response_key` is a per-export sequence number, not a
  // stable identifier for the participant or even for the response.
  return toCsv(
    ["response_key", "question_kind", "response_text", "cluster_label", "cluster_state", "confidence", "status", "status_source"],
    rows.map((r, i) => [
      `R-${String(i + 1).padStart(4, "0")}`, r.questionKind, r.responseText,
      r.clusterLabel, r.clusterState, r.confidence, r.status, r.statusSource,
    ]),
  );
}

export async function instructorCsv(instructorId: string, checkpointId: string): Promise<string> {
  await assertOwnsCheckpoint(instructorId, checkpointId);

  const matrix = await ungatedResponseMatrix(checkpointId);
  const enriched = await enrichWithClusterAndStatus(matrix);

  await recordAudit({
    actorType: "instructor", actorId: instructorId, action: "export.instructor",
    subjectType: "checkpoint", subjectId: checkpointId, metadata: { rowCount: enriched.length },
  });

  // Pseudonym only -- no name or email column, ever.
  return toCsv(
    ["participant_label", "question_kind", "response_text", "cluster_label", "cluster_state", "confidence", "status", "status_source"],
    enriched.map((r) => [
      r.participantLabel, r.questionKind, r.responseText, r.clusterLabel, r.clusterState,
      r.confidence, r.status, r.statusSource,
    ]),
  );
}
