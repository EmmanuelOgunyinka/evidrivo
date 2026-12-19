"use client";

import { useActionState } from "react";
import { generateLinksAction } from "./actions";
import styles from "./author.module.css";

/**
 * Task 20: there was previously no instructor-facing way to reach
 * `generateParticipantLinks` (src/server/participants.ts) at all -- it
 * only had integration-test callers. A pilot instructor needs a way to
 * mint links from the UI, so this panel is the entry point.
 *
 * Each generated link's raw token is shown exactly once, in this
 * response -- generateParticipantLinks never stores or logs it, so
 * losing this screen without copying the links means generating a fresh
 * batch, not recovering the old one.
 */
export function ParticipantsPanel({ checkpointId }: { checkpointId: string }) {
  const boundAction = generateLinksAction.bind(null, checkpointId);
  const [state, action, pending] = useActionState(boundAction, {} as never);
  const error = state && "error" in state ? state.error : null;
  const links = state && "links" in state ? state.links : null;

  return (
    <div className={styles.section}>
      <h2 className={styles.sectionTitle}>Participant links</h2>
      <form action={action} className={styles.linkForm}>
        <div className={styles.field}>
          <label htmlFor="link-count" className={styles.label}>
            Number of links to generate
          </label>
          <input
            id="link-count"
            name="count"
            type="number"
            min={1}
            max={200}
            defaultValue={1}
            required
            className={styles.input}
          />
        </div>
        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
        <button type="submit" disabled={pending} className={styles.button}>
          {pending ? "Generating…" : "Generate participant links"}
        </button>
      </form>

      {/* Always present, empty until a batch is generated, so a screen
          reader is already watching this node the moment there is
          something to announce. */}
      <p role="status" aria-live="polite" className={styles.hint}>
        {links && links.length > 0
          ? `${links.length} new ${links.length === 1 ? "link" : "links"} generated below.`
          : ""}
      </p>

      {links && links.length > 0 && (
        <>
          <p className={styles.hint}>
            Copy these now and send one to each student -- each works once, and the raw link is
            never shown again after you leave this page.
          </p>
          <ul className={styles.linkList}>
            {links.map((link) => (
              <li key={link.label} className={styles.linkItem}>
                <span className={styles.linkLabel}>{link.label}</span>{" "}
                <a href={link.url} className={styles.link}>
                  {link.url}
                </a>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
