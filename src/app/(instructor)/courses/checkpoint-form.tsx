"use client";

import { useActionState } from "react";
import { createCheckpointAction } from "./actions";
import styles from "./courses.module.css";

export function CheckpointForm({ courseId }: { courseId: string }) {
  const boundAction = createCheckpointAction.bind(null, courseId);
  const [state, action, pending] = useActionState(boundAction, {} as never);
  const error = state && "error" in state ? (state as { error: string }).error : null;

  return (
    <form action={action} className={styles.form}>
      <div className={styles.field}>
        <label htmlFor={`title-${courseId}`} className={styles.label}>
          Checkpoint title
        </label>
        <input
          id={`title-${courseId}`}
          name="title"
          type="text"
          required
          className={styles.input}
        />
      </div>
      <div className={styles.field}>
        <label htmlFor={`assignment-${courseId}`} className={styles.label}>
          Assignment text
        </label>
        <textarea
          id={`assignment-${courseId}`}
          name="assignmentText"
          required
          className={styles.textarea}
        />
      </div>
      <div className={styles.field}>
        <label htmlFor={`rubric-${courseId}`} className={styles.label}>
          Rubric text (optional)
        </label>
        <textarea
          id={`rubric-${courseId}`}
          name="rubricText"
          className={styles.textarea}
        />
      </div>
      <div className={styles.field}>
        <label htmlFor={`objectives-${courseId}`} className={styles.label}>
          Learning objectives
        </label>
        <p className={styles.hint}>
          One to three objectives, one per line.
        </p>
        <textarea
          id={`objectives-${courseId}`}
          name="objectives"
          required
          className={styles.textarea}
        />
      </div>
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      {/* M1: this used to say "...and draft questions" -- it only ever
          created the checkpoint. Drafting is its own explicit step on
          the checkpoint's author page. */}
      <button type="submit" disabled={pending} className={styles.button}>
        {pending ? "Creating…" : "Create checkpoint"}
      </button>
    </form>
  );
}
