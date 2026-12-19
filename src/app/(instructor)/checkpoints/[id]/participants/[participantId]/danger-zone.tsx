"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { purgeParticipantAction } from "./actions";
import styles from "./participant.module.css";

/**
 * The instructor-facing side of the consent document's promise that an
 * instructor can request a participant's data be deleted. Two explicit
 * steps stand between landing on this page and an irreversible delete:
 * opening the confirmation panel, then checking a box that restates in
 * plain text that this is permanent, before the delete control becomes
 * usable.
 */
export function DeleteParticipantSection({
  checkpointId,
  participantId,
  participantLabel,
}: {
  checkpointId: string;
  participantId: string;
  participantLabel: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [liveMessage, setLiveMessage] = useState("");
  const confirmHeadingRef = useRef<HTMLHeadingElement | null>(null);

  // Moves focus to the confirmation heading the moment the panel opens,
  // matching the pattern the review board uses for focus after a
  // mutation -- here the "mutation" a screen-reader user needs to be
  // dropped into is the confirmation step itself, not its outcome.
  useEffect(() => {
    if (open) confirmHeadingRef.current?.focus();
  }, [open]);

  async function handleDelete() {
    setPending(true);
    setError(null);
    setLiveMessage(`Deleting ${participantLabel}’s data…`);

    const result = await purgeParticipantAction(participantId);
    setPending(false);

    if ("error" in result) {
      setError(result.error);
      setLiveMessage("");
      return;
    }

    setLiveMessage(
      `${participantLabel}’s responses, consent record, and evidence statuses have been permanently deleted.`,
    );
    router.push(`/checkpoints/${checkpointId}/summary`);
  }

  return (
    <section aria-labelledby="danger-zone-heading" className={styles.dangerZone}>
      {/* Always present in the DOM before any content is put into it, so
          a screen reader is already watching this node by the time the
          delete completes -- the same live-region pattern used across
          this page's other mutations. */}
      <div role="status" aria-live="polite" className={styles.visuallyHidden}>
        {liveMessage}
      </div>

      <h2 id="danger-zone-heading" className={styles.dangerHeading}>
        Delete this participant&apos;s data
      </h2>

      {!open ? (
        <button
          type="button"
          className={styles.secondaryButton}
          onClick={() => {
            setOpen(true);
            setError(null);
          }}
        >
          Delete this participant&apos;s data
        </button>
      ) : (
        <div className={styles.confirmBlock}>
          <h3 ref={confirmHeadingRef} tabIndex={-1} className={styles.confirmHeading}>
            Confirm permanent deletion
          </h3>
          <p className={styles.confirmText}>
            This will permanently delete {participantLabel}&apos;s responses, consent record, and
            evidence statuses. <strong>This cannot be undone.</strong> {participantLabel} will no
            longer appear in this checkpoint&apos;s summary or exports.
          </p>

          <label className={styles.radioLabel}>
            <input
              type="checkbox"
              checked={acknowledged}
              onChange={(event) => setAcknowledged(event.target.checked)}
            />{" "}
            I understand this permanently deletes {participantLabel}&apos;s data and cannot be
            undone.
          </label>

          {error && (
            <p role="alert" className={styles.error}>
              {error}
            </p>
          )}

          <div className={styles.confirmActions}>
            <button
              type="button"
              aria-disabled={!acknowledged || pending}
              aria-describedby="delete-participant-hint"
              className={styles.dangerButton}
              onClick={(event) => {
                if (!acknowledged || pending) {
                  event.preventDefault();
                  return;
                }
                void handleDelete();
              }}
            >
              {pending ? "Deleting…" : "Permanently delete"}
            </button>
            <button
              type="button"
              className={styles.secondaryButton}
              onClick={() => {
                setOpen(false);
                setAcknowledged(false);
                setError(null);
              }}
            >
              Cancel
            </button>
          </div>
          <p id="delete-participant-hint" className={styles.hint}>
            Check the box above to confirm you understand this is permanent before the delete
            button can be used.
          </p>
        </div>
      )}
    </section>
  );
}
