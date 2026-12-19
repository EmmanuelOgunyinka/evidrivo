"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import styles from "./review.module.css";

/**
 * Unexpected failures while rendering the board (the expected "not
 * available" cases are handled in page.tsx). Never shows the raw error:
 * messages could carry internal detail. Focus moves to the heading so
 * keyboard and screen-reader users land on the explanation.
 */
export default function ReviewError({ reset }: { error: Error; reset: () => void }) {
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  return (
    <div className={styles.statePage}>
      <p className={styles.backLink}>
        <Link href="/courses">Back to courses</Link>
      </p>
      <h1 ref={headingRef} tabIndex={-1} className={styles.title}>
        This review didn&apos;t load
      </h1>
      <p>
        Something went wrong while loading the responses. No decisions were changed. Your
        earlier confirmations, rejections and moves are saved.
      </p>
      <div className={styles.actionRow}>
        <button type="button" className={styles.button} onClick={() => reset()}>
          Try again
        </button>
      </div>
    </div>
  );
}
