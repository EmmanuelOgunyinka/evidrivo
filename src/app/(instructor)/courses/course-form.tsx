"use client";

import { useActionState } from "react";
import { createCourseAction } from "./actions";
import styles from "./courses.module.css";

/**
 * M2: this used to be a plain inline server action with no error state
 * -- any thrown error (e.g. a missing end date) fell into Next's generic
 * error boundary instead of showing next to the field it was about. Now
 * matches the author page's pattern: useActionState, a field-level
 * role="alert" on rejection.
 */
export function CourseForm() {
  const [state, action, pending] = useActionState(createCourseAction, {} as never);
  const error = state && "error" in state ? (state as { error: string }).error : null;

  return (
    <form action={action} className={styles.form}>
      <div className={styles.field}>
        <label htmlFor="name" className={styles.label}>
          Course name
        </label>
        <input id="name" name="name" type="text" required className={styles.input} />
      </div>
      <div className={styles.field}>
        <label htmlFor="term" className={styles.label}>
          Term
        </label>
        <input id="term" name="term" type="text" required className={styles.input} />
      </div>
      <div className={styles.field}>
        <label htmlFor="endsOn" className={styles.label}>
          Course end date
        </label>
        <p className={styles.hint}>
          Required — Evidrivo automatically deletes a course&apos;s student data 90 days
          after this date.
        </p>
        <input id="endsOn" name="endsOn" type="date" required className={styles.input} />
      </div>
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      <button type="submit" disabled={pending} className={styles.button}>
        {pending ? "Adding…" : "Add course"}
      </button>
    </form>
  );
}
