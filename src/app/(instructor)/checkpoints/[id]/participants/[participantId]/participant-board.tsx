"use client";

import { useRef, useState, type FormEvent } from "react";
import type { EvidenceStatus } from "@/assessment-engine/status";
import { overrideStatusAction } from "../../summary/actions";
import styles from "./participant.module.css";

export interface BoardResponse {
  questionId: string;
  questionText: string;
  responseText: string;
  objectiveId: string | null;
  runId: string | null;
  clusterLabel: string | null;
  excerpt: string | null;
  status: EvidenceStatus;
}

const STATUS_OPTIONS: { value: EvidenceStatus; label: string }[] = [
  { value: "sufficient", label: "Sufficient" },
  { value: "mixed", label: "Mixed" },
  { value: "insufficient", label: "Insufficient" },
  { value: "review_required", label: "Review required" },
];

const STATUS_LABEL: Record<EvidenceStatus, string> = {
  sufficient: "Sufficient",
  mixed: "Mixed",
  insufficient: "Insufficient",
  review_required: "Review required",
};

function OverrideForm({
  checkpointId,
  participantId,
  objectiveId,
  runId,
  onOverridden,
}: {
  checkpointId: string;
  participantId: string;
  objectiveId: string;
  runId: string;
  onOverridden: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const status = String(formData.get("status") ?? "");
    const note = String(formData.get("note") ?? "");

    setPending(true);
    setError(null);
    const result = await overrideStatusAction(
      checkpointId, participantId, objectiveId, runId, status, note,
    );
    setPending(false);

    if ("error" in result) {
      setError(result.error);
      return;
    }
    setOpen(false);
    onOverridden();
  }

  return (
    <div className={styles.overrideBlock}>
      <button
        type="button"
        className={styles.secondaryButton}
        onClick={() => {
          setOpen((v) => !v);
          setError(null);
        }}
      >
        {open ? "Cancel override" : "Override this status"}
      </button>

      {open && (
        <form onSubmit={handleSubmit} className={styles.overrideForm}>
          {/* No default selection: the instructor decides which status
              this individual response demonstrates. */}
          <fieldset className={styles.fieldset}>
            <legend className={styles.legend}>What does this response demonstrate?</legend>
            {STATUS_OPTIONS.map((option) => (
              <label key={option.value} className={styles.radioLabel}>
                <input type="radio" name="status" value={option.value} required /> {option.label}
              </label>
            ))}
          </fieldset>

          <div className={styles.field}>
            <label htmlFor={`note-${objectiveId}-${runId}`} className={styles.label}>
              Note (optional)
            </label>
            <textarea
              id={`note-${objectiveId}-${runId}`}
              name="note"
              className={styles.textarea}
            />
          </div>

          {error && (
            <p role="alert" className={styles.error}>
              {error}
            </p>
          )}

          <button type="submit" disabled={pending} className={styles.button}>
            {pending ? "Saving…" : "Save override"}
          </button>
        </form>
      )}
    </div>
  );
}

export function ParticipantBoard({
  checkpointId,
  participantId,
  responses,
}: {
  checkpointId: string;
  participantId: string;
  responses: BoardResponse[];
}) {
  const [liveMessage, setLiveMessage] = useState("");
  const headingRefs = useRef<Record<string, HTMLHeadingElement | null>>({});

  return (
    <>
      {/* Always present in the DOM before any content is put into it, so
          a screen reader is already watching this node by the time an
          override completes. */}
      <div role="status" aria-live="polite" className={styles.visuallyHidden}>
        {liveMessage}
      </div>

      <ul className={styles.responseList}>
        {responses.map((response) => (
          <li key={response.questionId} className={styles.responseCard}>
            <h2
              ref={(el) => {
                headingRefs.current[response.questionId] = el;
              }}
              tabIndex={-1}
              className={styles.question}
            >
              {response.questionText}
            </h2>
            <p className={styles.responseText}>{response.responseText}</p>
            {response.clusterLabel && (
              <p className={styles.clusterLabel}>Grouped under: {response.clusterLabel}</p>
            )}
            {response.excerpt && (
              <p className={styles.excerpt}>Excerpt: &ldquo;{response.excerpt}&rdquo;</p>
            )}
            <p className={styles.status}>Current status: {STATUS_LABEL[response.status]}</p>

            {response.objectiveId && response.runId && (
              <OverrideForm
                checkpointId={checkpointId}
                participantId={participantId}
                objectiveId={response.objectiveId}
                runId={response.runId}
                onOverridden={() => {
                  setLiveMessage("Status overridden.");
                  headingRefs.current[response.questionId]?.focus();
                }}
              />
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
