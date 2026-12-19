import styles from "./review.module.css";

/** Streaming placeholder shaped like the board, so the layout does not jump when it arrives. */
export default function ReviewLoading() {
  return (
    <div className={styles.loading}>
      <h1 className={styles.title}>Review clusters</h1>
      <p role="status" className={styles.lead}>Loading responses and suggested groups…</p>
      <div className={styles.skeletonOverview} aria-hidden="true" />
      <div className={styles.columns} aria-hidden="true">
        <div className={styles.skeletonColumn}>
          <div className={styles.skeletonBlock} />
          <div className={styles.skeletonBlock} />
        </div>
        <div className={styles.skeletonColumn}>
          <div className={styles.skeletonPanel} />
          <div className={styles.skeletonPanel} />
        </div>
      </div>
    </div>
  );
}
