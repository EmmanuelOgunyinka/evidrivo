import { desc, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { analysisRuns, checkpoints } from "@/db/schema";
import { assertOwnsCheckpoint, requireInstructor } from "@/server/checkpoints";
import { closeCheckpointAction, draftAction, publishAction } from "./actions";
import { QuestionForm } from "./question-form";
import { PublishButton } from "./publish-button";
import { ParticipantsPanel } from "./participants-panel";
import styles from "./author.module.css";

const STATUS_LABEL: Record<string, string> = {
  draft: "Draft",
  published: "Published",
  closed: "Closed",
};

const KIND_LABEL: Record<string, string> = {
  explain_reasoning: "Explain reasoning",
  diagnose_error: "Diagnose the error",
  apply_changed_scenario: "Apply to a changed scenario",
};

export default async function AuthorPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const instructor = await requireInstructor();
  // Fails as "not found" for a stranger, never "forbidden" — see
  // assertOwnsCheckpoint's own doc comment.
  await assertOwnsCheckpoint(instructor.id, id);

  const checkpoint = await db.query.checkpoints.findFirst({
    where: eq(checkpoints.id, id),
    with: { questions: true },
  });
  if (!checkpoint) throw new Error("checkpoint not found");

  const questionRows = [...checkpoint.questions].sort((a, b) => a.position - b.position);
  const allApproved = questionRows.length === 3 && questionRows.every((q) => q.approvedAt !== null);
  const isDraft = checkpoint.status === "draft";
  const isClosed = checkpoint.status === "closed";

  const draftBound = draftAction.bind(null, id);
  const publishBound = publishAction.bind(null, id);
  const closeBound = closeCheckpointAction.bind(null, id);

  // Task 20: the checkpoint's questions were previously the only entry
  // point into analysis -- nothing anywhere linked to a question's run
  // review page (there was no instructor-facing way to discover a run's
  // id at all). "Latest run" mirrors the scoping src/server/export.ts and
  // src/server/summary.ts already use elsewhere.
  const questionRuns = isClosed
    ? await Promise.all(
        questionRows.map(async (question) => {
          const [run] = await db
            .select({ id: analysisRuns.id, state: analysisRuns.state })
            .from(analysisRuns)
            .where(eq(analysisRuns.questionId, question.id))
            .orderBy(desc(analysisRuns.startedAt))
            .limit(1);
          return { question, run: run ?? null };
        }),
      )
    : [];

  return (
    <>
      <h1 className={styles.title}>{checkpoint.title}</h1>
      <p className={styles.status}>
        Checkpoint status: {STATUS_LABEL[checkpoint.status] ?? checkpoint.status}
      </p>

      {isDraft ? (
        questionRows.length === 0 ? (
          <form action={draftBound}>
            <button type="submit" className={styles.button}>
              Draft three questions with AI
            </button>
          </form>
        ) : (
          <ol className={styles.questionList}>
            {questionRows.map((question) => (
              <li key={question.id} className={styles.questionCard}>
                <QuestionForm
                  checkpointId={id}
                  question={{
                    id: question.id,
                    kind: question.kind,
                    text: question.text,
                    approved: question.approvedAt !== null,
                    provenance: question.provenance,
                  }}
                />
              </li>
            ))}
          </ol>
        )
      ) : (
        // C2: once a checkpoint leaves draft, its questions are answered
        // evidence, not a form. Rendered read-only with a plain-language
        // reason, rather than editable forms an instructor could submit
        // only to have the server refuse the write.
        <div className={styles.readOnlyNotice}>
          <p>
            {checkpoint.status === "published"
              ? "This checkpoint has been published. Its questions are locked so that every respondent sees the same wording; they cannot be edited while responses are being collected."
              : "This checkpoint is closed. Its questions are locked because responses have already been analyzed against them."}
          </p>
          <ol className={styles.questionList}>
            {questionRows.map((question) => (
              <li key={question.id} className={styles.questionCard}>
                <p className={styles.questionKind}>
                  {KIND_LABEL[question.kind] ?? question.kind}
                </p>
                <p className={styles.questionState}>Status: Approved</p>
                <p>{question.text}</p>
              </li>
            ))}
          </ol>
        </div>
      )}

      {isDraft && (
        <div className={styles.publishSection}>
          <form action={publishBound}>
            <PublishButton enabled={allApproved} hintId="publish-hint" />
          </form>
          {!allApproved && (
            <p id="publish-hint" className={styles.publishHint}>
              Every question must be approved before this checkpoint can be published.
            </p>
          )}
        </div>
      )}

      {checkpoint.status === "published" && (
        <>
          <ParticipantsPanel checkpointId={id} />

          <div className={styles.section}>
            <h2 className={styles.sectionTitle}>Close this checkpoint</h2>
            <p className={styles.hint}>
              Closing stops new responses from being accepted and starts analysis on everything
              submitted so far. This cannot be undone.
            </p>
            <form action={closeBound}>
              <button type="submit" className={styles.secondaryButton}>
                Close checkpoint and start analysis
              </button>
            </form>
          </div>
        </>
      )}

      {isClosed && (
        <div className={styles.section}>
          <h2 className={styles.sectionTitle}>Analysis</h2>
          <ul className={styles.questionList}>
            {questionRuns.map(({ question, run }) => (
              <li key={question.id} className={styles.questionCard}>
                <p className={styles.questionKind}>
                  {KIND_LABEL[question.kind] ?? question.kind}
                </p>
                {!run && <p className={styles.questionState}>Analysis has not run yet.</p>}
                {run?.state === "pending" && (
                  <p className={styles.questionState}>Analysis is in progress.</p>
                )}
                {run?.state === "failed" && (
                  <p className={styles.questionState}>Analysis failed for this question.</p>
                )}
                {run?.state === "succeeded" && (
                  <a href={`/runs/${run.id}/review`} className={styles.link}>
                    Review clusters
                  </a>
                )}
              </li>
            ))}
          </ul>
          <p className={styles.hint}>
            <a href={`/checkpoints/${id}/summary`} className={styles.link}>
              View class summary
            </a>
          </p>
        </div>
      )}
    </>
  );
}
