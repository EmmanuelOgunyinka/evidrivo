import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import {
  analysisRuns, clusterMembers, clusters, objectives, questions, responses,
} from "@/db/schema";
import { validateClusterSet } from "@/assessment-engine/validate";
import {
  CLUSTERING_POLICY_VERSION, SCHEMA_VERSION,
} from "@/assessment-engine/policies/clustering";
import type { ModelProvider } from "@/assessment-engine/provider";
import type { StudentResponse } from "@/assessment-engine/types";
import { getProvider } from "@/providers";
import { classifyError, registerHandler } from "./jobs";
import { log } from "./log";
import { recordAudit } from "./audit";

/** Non-reversible. Lets two runs over identical input be recognised as such. */
export function hashAnalysisInput(questionText: string, rows: StudentResponse[]): string {
  const hash = createHash("sha256");
  hash.update(questionText);
  for (const row of [...rows].sort((a, b) => a.id.localeCompare(b.id))) {
    hash.update(" ");
    hash.update(row.id);
    hash.update(" ");
    hash.update(row.text);
  }
  return hash.digest("hex");
}

export async function runAnalysis(
  questionId: string,
  provider: ModelProvider = getProvider(),
): Promise<string> {
  const question = await db.query.questions.findFirst({ where: eq(questions.id, questionId) });
  if (!question) throw new Error(`question ${questionId} not found`);

  const objective = question.objectiveId
    ? await db.query.objectives.findFirst({ where: eq(objectives.id, question.objectiveId) })
    : null;

  const rows = await db.select().from(responses).where(eq(responses.questionId, questionId));
  const studentResponses: StudentResponse[] = rows.map((r) => ({ id: r.id, text: r.text }));
  const inputHash = hashAnalysisInput(question.text, studentResponses);

  const [run] = await db.insert(analysisRuns).values({
    questionId,
    state: "pending",
    modelId: "pending",
    policyVersion: CLUSTERING_POLICY_VERSION,
    schemaVersion: SCHEMA_VERSION,
    inputHash,
  }).returning();

  /**
   * Marks the run terminally failed in a single UPDATE (an earlier version
   * wrote `modelId`/`rawOutput` and the failure fields in two separate
   * statements; a crash between them left a `pending` row that already had
   * `rawOutput` -- see M8 in the fix-round report), records an audit event,
   * and logs a classification-only line. `extra` carries the model-call
   * fields for a gate rejection; it is omitted for a completeness,
   * provider, or persistence failure, where no model call ever produced
   * output worth recording.
   *
   * The audit event is unconditional. Review screens only load
   * `state = "succeeded"` runs, so without it a prohibited/completeness
   * gate failure resolves the job as `succeeded` (see I4) with nothing --
   * no failed job, no distinct log event -- to tell an instructor a
   * checkpoint's analysis silently produced no clusters. Ids and an enum
   * value only, per the audit-metadata rule.
   */
  const failRun = async (
    gate: string,
    message: string,
    extra: { modelId?: string; rawOutput?: unknown } = {},
  ) => {
    await db.update(analysisRuns).set({
      state: "failed",
      failureGate: gate,
      failureMessage: message,
      completedAt: new Date(),
      ...extra,
    }).where(eq(analysisRuns.id, run.id));

    await recordAudit({
      actorType: "system",
      action: "analysis.gate_failed",
      subjectType: "analysis_run",
      subjectId: run.id,
      metadata: { gate },
    });

    log("warn", "analysis.failed", { runId: run.id, questionId, gate });
    return run.id;
  };

  if (studentResponses.length === 0) {
    return failRun("completeness", "no submitted responses for this question");
  }

  let call;
  try {
    call = await provider.clusterResponses({
      questionText: question.text,
      objectiveText: objective?.text ?? "",
      responses: studentResponses,
    });
  } catch (error) {
    // The run row must never be left `pending` forever: mark it failed with
    // gate "provider" here, then rethrow so the job runner still sees the
    // failure and can decide whether to retry (a fresh `runAnalysis` call --
    // and thus a fresh, non-stranded run row -- on the next attempt).
    const message = error instanceof Error ? error.message : String(error);
    await failRun("provider", message);
    // Classification only (errorName/retryable/stopReason), never the raw
    // `message` -- it can carry a quoted snippet of raw model output, which
    // can itself carry a verbatim student excerpt. `failureMessage` above
    // is the one place that snippet is allowed to live, because
    // `analysis_runs` sits inside the Task 19 retention purge.
    const { errorName, retryable, stopReason } = classifyError(error);
    log("error", "analysis.provider_error", {
      runId: run.id, questionId, errorName, retryable, stopReason,
    });
    throw error;
  }

  // M2: this was the one step between the provider call and the
  // persistence transaction with no try/catch around it -- every other
  // step in this function fails the run and rethrows on an unexpected
  // throw; this one let an unexpected throw from the gates (rather than
  // an `ok: false` result, which the `if` below already handles) escape
  // with the run row left `pending`. A `pending` run is exactly what the
  // job queue retries up to 5 times, each retry stranding another row
  // and issuing a fresh billed model call -- the precise failure mode
  // every surrounding try/catch in this function exists to prevent.
  let validated;
  try {
    validated = validateClusterSet(call.value, studentResponses);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await failRun("completeness", message, { modelId: call.modelId, rawOutput: call.value });
    const { errorName, retryable, stopReason } = classifyError(error);
    log("error", "analysis.validation_error", {
      runId: run.id, questionId, errorName, retryable, stopReason,
    });
    throw error;
  }
  if (!validated.ok) {
    return failRun(validated.failure.gate, validated.failure.message, {
      modelId: call.modelId, rawOutput: call.value,
    });
  }

  try {
    await db.transaction(async (tx) => {
      for (const cluster of validated.value.clusters) {
        const [saved] = await tx.insert(clusters).values({
          runId: run.id,
          modelLabel: cluster.label,
          modelDescription: cluster.description,
          state: "unreviewed",
          // confirmedStatus stays null. The model does not get to set it.
        }).returning();

        for (const member of cluster.members) {
          await tx.insert(clusterMembers).values({
            clusterId: saved.id, runId: run.id,
            responseId: member.responseId, excerpt: member.excerpt, confidence: member.confidence,
          });
        }
      }

      for (const responseId of validated.value.unclustered) {
        await tx.insert(clusterMembers).values({
          clusterId: null, runId: run.id, responseId, excerpt: null, confidence: 0,
        });
      }

      await tx.update(analysisRuns).set({
        state: "succeeded", modelId: call.modelId, rawOutput: call.value, completedAt: new Date(),
      }).where(eq(analysisRuns.id, run.id));
    });
  } catch (error) {
    // Drizzle rolls the transaction's writes back on any throw -- a unique
    // violation, a dropped connection, an out-of-range value -- but without
    // this, the exception would simply escape with the run row still
    // `pending`. The job runner would then retry up to `maxAttempts`, and
    // each retry issues a fresh, billed model call while stranding another
    // `pending` row. Mark it failed here instead, then rethrow so the job
    // runner still records the attempt.
    const message = error instanceof Error ? error.message : String(error);
    await failRun("persistence", message, { modelId: call.modelId, rawOutput: call.value });
    const { errorName, retryable, stopReason } = classifyError(error);
    log("error", "analysis.persistence_error", {
      runId: run.id, questionId, errorName, retryable, stopReason,
    });
    throw error;
  }

  log("info", "analysis.succeeded", {
    runId: run.id, questionId,
    clusterCount: validated.value.clusters.length,
    unclusteredCount: validated.value.unclustered.length,
    inventedCount: validated.value.invented.length,
    duplicateCount: validated.value.duplicates.length,
    ungroundedExcerpts: validated.value.ungroundedExcerpts,
  });

  return run.id;
}

registerHandler("analysis", async (payload: { questionId: string }) => {
  await runAnalysis(payload.questionId);
});
