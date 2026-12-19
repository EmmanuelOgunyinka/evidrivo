"use client";

import styles from "./author.module.css";

/**
 * M5: a truly `disabled` button drops out of the tab order, so a
 * keyboard or screen-reader user never reaches it *or* the hint text
 * explaining why it's inert. This stays a real, focusable button with
 * `aria-disabled` and `aria-describedby` pointing at that hint, and the
 * click handler no-ops instead of letting the form submit when it
 * isn't meant to be actionable yet.
 */
export function PublishButton({
  enabled,
  hintId,
}: {
  enabled: boolean;
  hintId: string;
}) {
  return (
    <button
      type="submit"
      aria-disabled={!enabled}
      aria-describedby={enabled ? undefined : hintId}
      className={styles.button}
      onClick={(event) => {
        if (!enabled) event.preventDefault();
      }}
    >
      Publish checkpoint
    </button>
  );
}
