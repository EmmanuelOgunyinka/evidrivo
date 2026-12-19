import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { checkpoints, participants } from "@/db/schema";
import { assertOwnsCheckpoint, requireInstructor } from "@/server/checkpoints";
import { classSummary } from "@/server/summary";
import type { EvidenceStatus } from "@/assessment-engine/status";
import styles from "./summary.module.css";

const STATUS_COLUMNS: { key: EvidenceStatus; label: string }[] = [
  { key: "sufficient", label: "Sufficient" },
  { key: "mixed", label: "Mixed" },
  { key: "insufficient", label: "Insufficient" },
  { key: "review_required", label: "Review required" },
];

const PATTERN_CLASS: Record<EvidenceStatus, string> = {
  sufficient: styles.patternSufficient,
  mixed: styles.patternMixed,
  insufficient: styles.patternInsufficient,
  review_required: styles.patternReviewRequired,
};

export default async function ClassSummaryPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const instructor = await requireInstructor();

  let checkpoint: typeof checkpoints.$inferSelect;
  let summary: Awaited<ReturnType<typeof classSummary>>;
  let roster: { id: string; label: string }[];
  try {
    // Fails as "not found" for a stranger, never "forbidden" -- matching
    // the pattern `ReviewPage` and `ParticipantPage` already use.
    await assertOwnsCheckpoint(instructor.id, id);

    const found = await db.query.checkpoints.findFirst({ where: eq(checkpoints.id, id) });
    if (!found) throw new Error("checkpoint not found");
    checkpoint = found;

    summary = await classSummary(instructor.id, id);

    roster = await db
      .select({ id: participants.id, label: participants.label })
      .from(participants)
      .where(eq(participants.checkpointId, id));
    roster.sort((a, b) => a.label.localeCompare(b.label));
  } catch {
    return (
      <div className={styles.notice}>
        <h1 className={styles.title}>Checkpoint not found</h1>
        <p>This checkpoint isn&apos;t available, or you don&apos;t have access to it.</p>
      </div>
    );
  }

  return (
    <>
      <h1 className={styles.title}>{checkpoint.title}: class summary</h1>

      <section className={styles.section}>
        <h2 className={styles.sectionTitle}>Evidence by objective</h2>
        <div className={styles.tableWrap} role="region" aria-label="Evidence by objective table" tabIndex={0} data-scroll-region="table">
          <table className={styles.table}>
            <caption className={styles.caption}>
              How many participants demonstrated each evidence status against each learning
              objective. This is a count of evidence, not a ranking of students and not a single
              class score.
            </caption>
            <thead>
              <tr>
                <th scope="col" className={styles.rowHeaderCol}>
                  Objective
                </th>
                {STATUS_COLUMNS.map((column) => (
                  <th key={column.key} scope="col">
                    {column.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {summary.objectives.map((objective) => (
                <tr key={objective.id}>
                  <th scope="row" className={styles.rowHeader}>
                    {objective.text}
                  </th>
                  {STATUS_COLUMNS.map((column) => (
                    <td key={column.key} className={`${styles.cell} ${PATTERN_CLASS[column.key]}`}>
                      <span className={styles.cellCount}>{objective.counts[column.key]}</span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className={styles.legendNote}>
          Each cell&apos;s fill pattern repeats its column&apos;s status, so the table reads
          correctly without relying on colour.
        </p>
      </section>

      <section className={styles.section}>
        <h2 className={styles.sectionTitle}>Confirmed learning patterns</h2>
        {summary.misconceptions.length === 0 ? (
          <p className={styles.empty}>
            No learning pattern has been confirmed yet for this checkpoint.
          </p>
        ) : (
          <ol className={styles.misconceptionList}>
            {summary.misconceptions.map((m, index) => (
              <li key={`${m.label}-${index}`} className={styles.misconceptionCard}>
                <span className={styles.misconceptionLabel}>{m.label}</span>
                <span className={styles.misconceptionCount}>
                  {m.memberCount} {m.memberCount === 1 ? "response" : "responses"}
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className={styles.section}>
        <h2 className={styles.sectionTitle}>Exports</h2>
        <p className={styles.rosterNote}>
          This export lists every participant by pseudonym, alongside their responses, cluster,
          and evidence status.
        </p>
        <p className={styles.rosterList}>
          <a href={`/checkpoints/${id}/export`} className={styles.rosterLink}>
            Download instructor CSV
          </a>
        </p>
      </section>

      <section className={styles.section}>
        <h2 className={styles.sectionTitle}>Participants</h2>
        <p className={styles.rosterNote}>
          Listed by pseudonym in alphabetical order — not by score or evidence status.
        </p>
        <ul className={styles.rosterList}>
          {roster.map((participant) => (
            <li key={participant.id}>
              <a
                href={`/checkpoints/${id}/participants/${participant.id}`}
                className={styles.rosterLink}
              >
                {participant.label}
              </a>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
