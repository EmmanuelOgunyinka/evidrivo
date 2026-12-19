import Link from "next/link";
import { requireInstructor } from "@/server/checkpoints";
import { loadRunForReview, type RunForReview } from "@/server/review";
import { ClusterBoard } from "./cluster-board";
import styles from "./review.module.css";

export default async function ReviewPage({
  params,
}: {
  params: Promise<{ runId: string }>;
}) {
  const { runId } = await params;
  const instructor = await requireInstructor();

  let run: RunForReview;
  try {
    // Fails as "not found" for a stranger, a bogus id, or a run that
    // hasn't succeeded yet -- a pending or failed run must never render
    // as evidence, and none of those cases gets a distinct message that
    // would let a caller distinguish them from each other.
    run = await loadRunForReview(instructor.id, runId);
  } catch {
    return (
      <div className={styles.statePage}>
        <p className={styles.backLink}>
          <Link href="/courses">Back to courses</Link>
        </p>
        <h1 className={styles.title}>Nothing to review yet</h1>
        <p>
          This run isn&apos;t available for review. It may still be processing, it may have
          failed, or you may not have access to it.
        </p>
        <p>
          Nothing has been changed. Open the checkpoint from your courses to see its analysis
          status, or try this page again in a few minutes.
        </p>
        <div className={styles.actionRow}>
          <Link href="/courses" className={styles.linkButton}>Open your courses</Link>
        </div>
      </div>
    );
  }

  return (
    <>
      <p className={styles.backLink}>
        {run.checkpointId ? (
          <Link href={`/checkpoints/${run.checkpointId}/author`}>Back to checkpoint</Link>
        ) : (
          <Link href="/courses">Back to courses</Link>
        )}
      </p>
      <h1 className={styles.title}>Review clusters</h1>
      <p className={styles.lead}>
        Read how students reasoned, check the AI&apos;s suggested clusters against their words,
        and decide what each cluster shows.
      </p>
      <ClusterBoard
        runId={runId}
        questionText={run.questionText}
        clusters={run.clusters}
        unclustered={run.unclustered}
        reviewedAt={run.reviewedAt ? run.reviewedAt.toISOString() : null}
        carriedOverrideCount={run.carriedOverrideCount}
      />
    </>
  );
}
