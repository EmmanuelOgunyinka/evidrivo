import type { EvidenceStatus } from "@/assessment-engine/status";
import styles from "./review.module.css";

/*
 * Provenance and status markers for the review board. Every marker pairs
 * a drawn icon with visible text, so neither provenance nor status is
 * ever carried by color alone (see DESIGN.md, "Provenance" and
 * "Evidence statuses"). Icons are decorative (aria-hidden); the text is
 * the accessible content.
 */

type IconName =
  | "ai" | "instructor" | "sufficient" | "mixed" | "insufficient" | "review" | "rejected";

function Icon({ name }: { name: IconName }) {
  const common = {
    width: 14, height: 14, viewBox: "0 0 16 16", fill: "none",
    stroke: "currentColor", strokeWidth: 1.6, "aria-hidden": true, focusable: false,
    className: styles.icon,
  } as const;
  switch (name) {
    case "ai":
      // Dotted ring: a suggestion, not a settled mark.
      return (
        <svg {...common} strokeDasharray="2.2 2.2" strokeLinecap="round">
          <circle cx="8" cy="8" r="6.2" />
          <circle cx="8" cy="8" r="1.6" fill="currentColor" stroke="none" />
        </svg>
      );
    case "instructor":
    case "sufficient":
      return (
        <svg {...common}>
          <circle cx="8" cy="8" r="6.2" />
          <path d="M5.2 8.2l1.9 1.9 3.8-4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "mixed":
      return (
        <svg {...common}>
          <circle cx="8" cy="8" r="6.2" />
          <path d="M8 1.8a6.2 6.2 0 0 1 0 12.4z" fill="currentColor" stroke="none" />
        </svg>
      );
    case "insufficient":
      return (
        <svg {...common} strokeLinecap="round">
          <circle cx="8" cy="8" r="6.2" />
          <path d="M5.3 8h5.4" />
        </svg>
      );
    case "review":
      return (
        <svg {...common}>
          <circle cx="8" cy="8" r="6.2" />
          <circle cx="5.2" cy="8" r="0.9" fill="currentColor" stroke="none" />
          <circle cx="8" cy="8" r="0.9" fill="currentColor" stroke="none" />
          <circle cx="10.8" cy="8" r="0.9" fill="currentColor" stroke="none" />
        </svg>
      );
    case "rejected":
      return (
        <svg {...common} strokeLinecap="round">
          <circle cx="8" cy="8" r="6.2" />
          <path d="M3.8 12.2l8.4-8.4" />
        </svg>
      );
  }
}

export function ProvenanceChip({ source, children }: { source: "ai" | "instructor"; children: React.ReactNode }) {
  return (
    <span className={source === "ai" ? styles.chipAi : styles.chipInstructor}>
      <Icon name={source} />
      {children}
    </span>
  );
}

export const STATUS_LABEL: Record<EvidenceStatus, string> = {
  sufficient: "Sufficient",
  mixed: "Mixed",
  insufficient: "Insufficient",
  review_required: "Review required",
};

const STATUS_CLASS: Record<EvidenceStatus, string> = {
  sufficient: styles.statusSufficient,
  mixed: styles.statusMixed,
  insufficient: styles.statusInsufficient,
  review_required: styles.statusReview,
};

const STATUS_ICON: Record<EvidenceStatus, IconName> = {
  sufficient: "sufficient",
  mixed: "mixed",
  insufficient: "insufficient",
  review_required: "review",
};

export function StatusBadge({ status }: { status: EvidenceStatus }) {
  return (
    <span className={`${styles.badge} ${STATUS_CLASS[status]}`}>
      <Icon name={STATUS_ICON[status]} />
      {STATUS_LABEL[status]}
    </span>
  );
}

export type ReviewState = "unreviewed" | "confirmed" | "rejected";

export const STATE_LABEL: Record<ReviewState, string> = {
  unreviewed: "Not yet reviewed",
  confirmed: "Confirmed",
  rejected: "Rejected",
};

const STATE_CLASS: Record<ReviewState, string> = {
  unreviewed: styles.stateUnreviewed,
  confirmed: styles.stateConfirmed,
  rejected: styles.stateRejected,
};

const STATE_ICON: Record<ReviewState, IconName> = {
  unreviewed: "review",
  confirmed: "instructor",
  rejected: "rejected",
};

export function StateBadge({ state }: { state: ReviewState }) {
  return (
    <span className={`${styles.badge} ${STATE_CLASS[state]}`}>
      <Icon name={STATE_ICON[state]} />
      {STATE_LABEL[state]}
    </span>
  );
}
