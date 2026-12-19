import { assertOwnsCheckpoint, requireInstructor } from "@/server/checkpoints";
import { participantDetail } from "@/server/summary";
import { DeleteParticipantSection } from "./danger-zone";
import { ParticipantBoard } from "./participant-board";
import styles from "./participant.module.css";

export default async function ParticipantPage({
  params,
}: {
  params: Promise<{ id: string; participantId: string }>;
}) {
  const { id, participantId } = await params;
  const instructor = await requireInstructor();
  // Fails as "not found" for a stranger, never "forbidden".
  await assertOwnsCheckpoint(instructor.id, id);

  let detail;
  try {
    detail = await participantDetail(instructor.id, participantId);
  } catch {
    return (
      <div className={styles.notice}>
        <h1 className={styles.title}>Participant not found</h1>
        <p>This participant isn&apos;t available, or you don&apos;t have access to them.</p>
      </div>
    );
  }

  return (
    <>
      <h1 className={styles.title}>{detail.participant.label}</h1>
      <p className={styles.meta}>
        {detail.participant.submittedAt
          ? `Submitted ${detail.participant.submittedAt.toLocaleString()}`
          : "Not yet submitted"}
      </p>

      <ParticipantBoard
        checkpointId={id}
        participantId={participantId}
        responses={detail.responses}
      />

      <DeleteParticipantSection
        checkpointId={id}
        participantId={participantId}
        participantLabel={detail.participant.label}
      />
    </>
  );
}
