"use client";

import { useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { EvidenceStatus } from "@/assessment-engine/status";
import {
  confirmClusterAction, markRunReviewedAction, mergeClustersAction,
  reassignMemberAction, rejectClusterAction, splitClusterAction,
} from "./actions";
import {
  ProvenanceChip, STATE_LABEL, STATUS_LABEL, StateBadge, StatusBadge,
} from "./review-badges";
import styles from "./review.module.css";

export interface BoardMember {
  memberId: string;
  responseId: string;
  responseText: string;
  excerpt: string | null;
  confidence: number;
  reassignedByInstructor: boolean;
}

export interface BoardCluster {
  id: string;
  modelLabel: string;
  modelDescription: string;
  instructorLabel: string | null;
  state: "unreviewed" | "confirmed" | "rejected";
  confirmedStatus: EvidenceStatus | null;
  members: BoardMember[];
}

const STATUS_OPTIONS: { value: EvidenceStatus; label: string; hint: string }[] = [
  { value: "sufficient", label: STATUS_LABEL.sufficient, hint: "These responses show the objective." },
  { value: "mixed", label: STATUS_LABEL.mixed, hint: "Partly shown, or shown with a gap worth teaching to." },
  { value: "insufficient", label: STATUS_LABEL.insufficient, hint: "These responses do not yet show the objective." },
  { value: "review_required", label: STATUS_LABEL.review_required, hint: "Not enough to decide; keep it open." },
];

function clusterDisplayLabel(cluster: BoardCluster): string {
  return cluster.instructorLabel ?? cluster.modelLabel;
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

const quote = (text: string) => `“${text}”`;

/**
 * Renders the student's full response with the AI-selected excerpt
 * marked in place, so the instructor reads the evidence inside its
 * context instead of as a detached quote. Excerpts are grounded (exact
 * substrings, see assessment-engine/grounding.ts) but need not fall on
 * word boundaries, so nothing is inserted inside the text itself; the
 * excerpt is repeated once for screen readers after the response. If an
 * excerpt is somehow not found, the full text is shown untouched and the
 * excerpt is listed separately rather than guessed at.
 */
function ResponseText({ text, excerpt }: { text: string; excerpt: string | null }) {
  const at = excerpt ? text.indexOf(excerpt) : -1;
  if (!excerpt || at < 0) {
    return (
      <>
        <blockquote className={styles.studentText}><p>{text}</p></blockquote>
        {excerpt && (
          <p className={styles.excerptFallback}>
            <ProvenanceChip source="ai">AI-selected excerpt</ProvenanceChip>
            <span>{quote(excerpt)}</span>
          </p>
        )}
      </>
    );
  }
  return (
    <>
      <blockquote className={styles.studentText}>
        <p>
          {text.slice(0, at)}
          <mark className={styles.excerptMark}>{excerpt}</mark>
          {text.slice(at + excerpt.length)}
        </p>
      </blockquote>
      <p className={styles.visuallyHidden}>AI-selected excerpt: {quote(excerpt)}</p>
    </>
  );
}

interface MoveUndo {
  responseId: string;
  backTo: string | null;
}

/**
 * "Move to cluster" -- the one control every member row gets, whether or
 * not any drag-and-drop is ever layered on top of it. A drag-only
 * affordance would exclude an instructor who cannot drag; this select is
 * always here and is never removed by a drag interaction being present.
 *
 * Choosing an option commits the move immediately, which keeps it
 * operable from the keyboard alone (tests/e2e/a11y.spec.ts); the board
 * pairs every move with a visible message and an Undo. The current
 * location is always an option and leads with "Current:", so it survives
 * truncation in a narrow select. A failure is shown under the select.
 * Pending uses aria-disabled, not disabled, so focus is never thrown to
 * the document body mid-request.
 */
function MoveToClusterSelect({
  runId,
  member,
  clusters,
  currentClusterId,
  onMoved,
}: {
  runId: string;
  member: BoardMember;
  clusters: BoardCluster[];
  currentClusterId: string | null;
  onMoved: (message: string, undo: MoveUndo) => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const selectId = `move-${member.memberId}`;
  const errorId = `${selectId}-error`;

  return (
    <div className={styles.moveField}>
      <label htmlFor={selectId} className={styles.moveLabel}>
        Move to cluster
      </label>
      <select
        id={selectId}
        className={styles.select}
        aria-disabled={pending || undefined}
        aria-describedby={error ? errorId : undefined}
        value={currentClusterId ?? "unclustered"}
        onChange={async (event) => {
          if (pending) return;
          const value = event.target.value;
          const toClusterId = value === "unclustered" ? null : value;
          if (toClusterId === currentClusterId) return;
          setPending(true);
          setError(null);
          try {
            const result = await reassignMemberAction(runId, member.responseId, toClusterId);
            if ("error" in result) {
              setError(`This response was not moved. ${result.error}`);
              return;
            }
            const destination = clusters.find((c) => c.id === toClusterId);
            onMoved(
              (destination
                ? `Response moved to a different cluster. It is now in ${quote(clusterDisplayLabel(destination))}.`
                : "Response moved to the unclustered bucket.") +
                " Any cluster it left or joined is back to Not yet reviewed.",
              { responseId: member.responseId, backTo: currentClusterId },
            );
          } finally {
            setPending(false);
          }
        }}
      >
        <option value="unclustered">
          {currentClusterId === null ? "Current: Unclustered" : "Unclustered"}
        </option>
        {clusters.map((c) => (
          <option key={c.id} value={c.id}>
            {c.id === currentClusterId ? `Current: ${clusterDisplayLabel(c)}` : clusterDisplayLabel(c)}
          </option>
        ))}
      </select>
      {pending && <span className={styles.pendingText}>Moving…</span>}
      {error && (
        <p id={errorId} role="alert" className={styles.error}>
          {error}
        </p>
      )}
    </div>
  );
}

function ResponseCard({
  index, total, member, children, unclustered = false,
}: {
  index: number;
  total: number;
  member: BoardMember;
  children: ReactNode;
  unclustered?: boolean;
}) {
  return (
    <li className={styles.responseCard}>
      <div className={styles.responseMeta}>
        <span className={styles.responseNumber}>Response {index + 1} of {total}</span>
        {unclustered && <StatusBadge status="review_required" />}
        {member.reassignedByInstructor && (
          <ProvenanceChip source="instructor">Moved by instructor</ProvenanceChip>
        )}
      </div>
      <ResponseText text={member.responseText} excerpt={unclustered ? null : member.excerpt} />
      {!unclustered && (
        <p className={styles.annotation}>
          {member.excerpt && <ProvenanceChip source="ai">AI-selected excerpt</ProvenanceChip>}
          {member.reassignedByInstructor ? (
            // The model never placed this response here, so its grouping
            // confidence says nothing about this placement.
            <span className={styles.confidence}>Placed by you, so no AI grouping confidence applies</span>
          ) : (
            <span className={styles.confidence}>
              AI grouping confidence: {Math.round(member.confidence * 100)}%
              <span className={styles.confidenceHint}> · not a measure of understanding</span>
            </span>
          )}
        </p>
      )}
      {children}
    </li>
  );
}

/** Formats in the instructor's own locale and timezone, not the server's. */
function LocalDateTime({ iso }: { iso: string }) {
  const formatted = new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium", timeStyle: "short",
  }).format(new Date(iso));
  return <time dateTime={iso} suppressHydrationWarning>{formatted}</time>;
}

function decisionHint(cluster: BoardCluster): string {
  if (cluster.state === "confirmed" && cluster.confirmedStatus) {
    return `You set this cluster to ${STATUS_LABEL[cluster.confirmedStatus]} for its ${plural(cluster.members.length, "response", "responses")}. Moving a response in or out returns it to Not yet reviewed.`;
  }
  if (cluster.state === "rejected") {
    return "You rejected this grouping. Its responses stay Review required. Move them to another cluster, or confirm this cluster to reopen it.";
  }
  return "Nothing here changes a student's evidence status until you confirm this cluster and choose what it shows.";
}

export function ClusterBoard({
  runId,
  questionText,
  clusters,
  unclustered,
  reviewedAt,
  carriedOverrideCount,
}: {
  runId: string;
  questionText: string;
  clusters: BoardCluster[];
  unclustered: BoardMember[];
  /** ISO timestamp, formatted on the client. */
  reviewedAt: string | null;
  carriedOverrideCount: number;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(clusters[0]?.id ?? null);
  // One status region, rendered as a visible bar once a mutation speaks.
  // Seeded with the carried-forward note for completeness; the same fact
  // is also shown in the overview, since text present at mount is not
  // reliably announced.
  const [liveMessage, setLiveMessage] = useState(
    carriedOverrideCount > 0
      ? `${carriedOverrideCount} instructor ${carriedOverrideCount === 1 ? "override was" : "overrides were"} carried forward from a previous run of this question.`
      : "",
  );
  const [barVisible, setBarVisible] = useState(false);
  const [undo, setUndo] = useState<MoveUndo | null>(null);
  const [undoPending, setUndoPending] = useState(false);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [splitOpen, setSplitOpen] = useState(false);
  const [rejectConfirmOpen, setRejectConfirmOpen] = useState(false);
  const [checkedResponseIds, setCheckedResponseIds] = useState<Set<string>>(new Set());
  const [mergeTargetId, setMergeTargetId] = useState("");
  const [mergeConfirmOpen, setMergeConfirmOpen] = useState(false);

  const [confirmPending, setConfirmPending] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [splitPending, setSplitPending] = useState(false);
  const [splitError, setSplitError] = useState<string | null>(null);
  const [mergePending, setMergePending] = useState(false);
  const [mergeError, setMergeError] = useState<string | null>(null);
  const [rejectPending, setRejectPending] = useState(false);
  const [rejectError, setRejectError] = useState<string | null>(null);
  const [markPending, setMarkPending] = useState(false);
  const [markError, setMarkError] = useState<string | null>(null);

  // Stable focus targets for after a mutation, so focus never falls back
  // to the top of the document while the instructor is mid-task.
  const detailHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const responsesHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const unclusteredHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const finishHeadingRef = useRef<HTMLHeadingElement | null>(null);

  const selected = useMemo(
    () => clusters.find((c) => c.id === selectedId) ?? null,
    [clusters, selectedId],
  );

  const otherClusters = clusters.filter((c) => c.id !== selected?.id);
  const decidedCount = clusters.filter((c) => c.state !== "unreviewed").length;
  const groupedCount = clusters.reduce((sum, c) => sum + c.members.length, 0);
  const nextUnreviewed = clusters.find((c) => c.state === "unreviewed" && c.id !== selected?.id) ?? null;
  const mergeTarget = clusters.find((c) => c.id === mergeTargetId) ?? null;
  const anyFormOpen = confirmOpen || splitOpen || rejectConfirmOpen;

  /** Clear-then-set so an identical message is announced again. */
  function announce(message: string, nextUndo: MoveUndo | null = null) {
    setUndo(nextUndo);
    setBarVisible(true);
    setLiveMessage("");
    window.setTimeout(() => setLiveMessage(message), 60);
  }

  function selectCluster(clusterId: string) {
    setSelectedId(clusterId);
    setConfirmOpen(false);
    setConfirmError(null);
    setSplitOpen(false);
    setSplitError(null);
    setRejectConfirmOpen(false);
    setRejectError(null);
    setMergeError(null);
    setMergeConfirmOpen(false);
    setCheckedResponseIds(new Set());
    setMergeTargetId("");
  }

  async function handleConfirmSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    const formData = new FormData(event.currentTarget);
    const label = String(formData.get("label") ?? "");
    const status = String(formData.get("status") ?? "");

    setConfirmPending(true);
    setConfirmError(null);
    const result = await confirmClusterAction(runId, selected.id, label, status);
    setConfirmPending(false);

    if ("error" in result) {
      setConfirmError(result.error);
      return;
    }
    setConfirmOpen(false);
    announce(`${label.trim() || clusterDisplayLabel(selected)} confirmed.`);
    detailHeadingRef.current?.focus();
  }

  async function handleReject() {
    if (!selected) return;
    const label = clusterDisplayLabel(selected);
    setRejectPending(true);
    setRejectError(null);
    const result = await rejectClusterAction(runId, selected.id);
    setRejectPending(false);
    if ("error" in result) {
      setRejectError(result.error);
      return;
    }
    setRejectConfirmOpen(false);
    announce(`${label} was rejected. Its responses now need review.`);
    detailHeadingRef.current?.focus();
  }

  async function handleSplitSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    const formData = new FormData(event.currentTarget);
    const newLabel = String(formData.get("newLabel") ?? "");

    setSplitPending(true);
    setSplitError(null);
    const result = await splitClusterAction(runId, selected.id, [...checkedResponseIds], newLabel);
    setSplitPending(false);

    if ("error" in result) {
      setSplitError(result.error);
      return;
    }
    setSplitOpen(false);
    setCheckedResponseIds(new Set());
    announce(`The selected responses were split into a new cluster: ${quote(newLabel.trim())}.`);
    detailHeadingRef.current?.focus();
  }

  function handleMergeSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    if (!mergeTargetId) {
      setMergeError("Choose a cluster to merge into.");
      return;
    }
    setMergeError(null);
    setMergeConfirmOpen(true);
  }

  async function handleMergeConfirmed() {
    if (!selected || !mergeTarget) return;
    const sourceLabel = clusterDisplayLabel(selected);
    const targetLabel = clusterDisplayLabel(mergeTarget);
    const targetId = mergeTarget.id;
    setMergePending(true);
    setMergeError(null);
    const result = await mergeClustersAction(runId, selected.id, targetId);
    setMergePending(false);

    if ("error" in result) {
      setMergeError(result.error);
      return;
    }
    selectCluster(targetId);
    announce(`The clusters were merged: ${quote(sourceLabel)} is now part of ${quote(targetLabel)}, which needs review again.`);
    detailHeadingRef.current?.focus();
  }

  function handleMoved(message: string, nextUndo: MoveUndo, fromUnclustered: boolean) {
    announce(message, nextUndo);
    (fromUnclustered ? unclusteredHeadingRef : responsesHeadingRef).current?.focus();
  }

  async function handleUndo() {
    if (!undo) return;
    setUndoPending(true);
    const result = await reassignMemberAction(runId, undo.responseId, undo.backTo);
    setUndoPending(false);
    announce(
      "error" in result
        ? `The move was not undone. ${result.error}`
        : "Move undone. The response is back where it was; affected clusters need review again.",
    );
  }

  async function handleMarkReviewed(dismissUnclustered: boolean) {
    setMarkPending(true);
    setMarkError(null);
    const result = await markRunReviewedAction(runId, dismissUnclustered);
    setMarkPending(false);
    if ("error" in result) {
      setMarkError(result.error);
      return;
    }
    announce("This run is marked reviewed.");
    finishHeadingRef.current?.focus();
  }

  return (
    <div className={`${styles.board} ${barVisible ? styles.boardWithBar : ""}`}>
      {/* The status region is always in the DOM before anything is put
          into it, so assistive technology is already watching it. It
          becomes a visible bar once a mutation speaks, so sighted
          instructors get the same confirmation. */}
      <div className={barVisible ? styles.feedbackBar : undefined}>
        <p
          role="status"
          aria-live="polite"
          className={barVisible ? styles.feedbackText : styles.visuallyHidden}
        >
          {liveMessage}
        </p>
        {barVisible && (
          <div className={styles.feedbackActions}>
            {undo && (
              <button
                type="button"
                className={styles.secondaryButton}
                aria-disabled={undoPending || undefined}
                onClick={() => { if (!undoPending) void handleUndo(); }}
              >
                {undoPending ? "Undoing…" : "Undo move"}
              </button>
            )}
            <button
              type="button"
              className={styles.secondaryButton}
              onClick={() => { setBarVisible(false); setUndo(null); }}
            >
              Dismiss message
            </button>
          </div>
        )}
      </div>

      <section aria-label="Question and progress" className={styles.overview}>
        <div className={styles.questionBlock}>
          <p className={styles.overviewLabel}>Question</p>
          <p className={styles.question}>{questionText}</p>
        </div>
        <dl className={styles.progress}>
          <div>
            <dt>Clusters decided</dt>
            <dd>{decidedCount} of {clusters.length}</dd>
          </div>
          <div>
            <dt>Responses in clusters</dt>
            <dd>{groupedCount}</dd>
          </div>
          <div>
            <dt>Unclustered</dt>
            <dd>{unclustered.length}</dd>
          </div>
          <div>
            <dt>Review</dt>
            <dd>{reviewedAt ? "Marked reviewed" : "In progress"}</dd>
          </div>
        </dl>
        {reviewedAt && (
          <p className={styles.notice}>
            This run was marked reviewed on <LocalDateTime iso={reviewedAt} />.
          </p>
        )}
        {carriedOverrideCount > 0 && (
          <p className={styles.notice}>
            {carriedOverrideCount} instructor {carriedOverrideCount === 1 ? "override" : "overrides"}{" "}
            from a previous run of this question {carriedOverrideCount === 1 ? "was" : "were"} carried
            forward onto this run.
          </p>
        )}
        <ul className={styles.legend} aria-label="How to read this page">
          <li>
            <ProvenanceChip source="ai">AI suggestion</ProvenanceChip>
            <span>A starting point the model proposed. It never sets a status.</span>
          </li>
          <li>
            <ProvenanceChip source="instructor">Instructor decision</ProvenanceChip>
            <span>Your choice. Evidence statuses come only from these.</span>
          </li>
        </ul>
      </section>

      <div className={styles.columns}>
        <nav aria-label="Clusters" className={styles.clusterNav}>
          <h2 className={styles.columnHeading}>Clusters ({clusters.length})</h2>
          {clusters.length === 0 ? (
            <p className={styles.navEmpty}>No clusters were suggested for this run.</p>
          ) : (
            <ul className={styles.clusterList}>
              {clusters.map((cluster) => (
                <li key={cluster.id}>
                  <button
                    type="button"
                    aria-current={cluster.id === selectedId ? "true" : undefined}
                    className={styles.clusterButton}
                    onClick={() => selectCluster(cluster.id)}
                  >
                    <span className={styles.clusterButtonLabel}>{clusterDisplayLabel(cluster)}</span>
                    <span className={styles.clusterButtonSource}>
                      {cluster.instructorLabel ? "Instructor label" : "AI-suggested label"}
                    </span>
                    <span className={styles.clusterButtonMeta}>
                      <StateBadge state={cluster.state} />
                      {cluster.confirmedStatus && <StatusBadge status={cluster.confirmedStatus} />}
                      <span className={styles.count}>
                        {plural(cluster.members.length, "response", "responses")}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </nav>

        <section aria-label="Selected cluster" className={styles.detail}>
          {selected ? (
            <>
              <header className={styles.detailHeader}>
                <ProvenanceChip source={selected.instructorLabel ? "instructor" : "ai"}>
                  {selected.instructorLabel ? "Instructor label" : "AI-suggested label"}
                </ProvenanceChip>
                <h2 ref={detailHeadingRef} tabIndex={-1} className={styles.detailHeading}>
                  {clusterDisplayLabel(selected)}
                </h2>
                {selected.instructorLabel && selected.instructorLabel !== selected.modelLabel && (
                  <p className={styles.originalLabel}>
                    Originally suggested as {quote(selected.modelLabel)}
                  </p>
                )}
                <div className={styles.aiSummary}>
                  <p className={styles.aiSummaryLabel}>
                    <ProvenanceChip source="ai">AI suggestion</ProvenanceChip>
                    Why the model grouped these responses
                  </p>
                  <p className={styles.detailDescription}>{selected.modelDescription}</p>
                </div>
              </header>

              <section aria-labelledby="decision-heading" className={styles.decisionPanel}>
                <div className={styles.decisionTop}>
                  <div>
                    <h3 id="decision-heading" className={styles.panelHeading}>Instructor decision</h3>
                    <p className={styles.detailState}>
                      Status: {STATE_LABEL[selected.state]}
                      {selected.confirmedStatus && ` — ${STATUS_LABEL[selected.confirmedStatus]}`}
                    </p>
                  </div>
                  <div className={styles.decisionBadges} aria-hidden="true">
                    <StateBadge state={selected.state} />
                    {selected.confirmedStatus && <StatusBadge status={selected.confirmedStatus} />}
                  </div>
                </div>
                <p className={styles.panelHint}>{decisionHint(selected)}</p>

                <div className={styles.actionRow}>
                  <button
                    type="button"
                    aria-controls={confirmOpen ? "confirm-form" : undefined}
                    className={anyFormOpen ? styles.secondaryButton : styles.button}
                    onClick={() => {
                      setConfirmOpen((v) => !v);
                      setSplitOpen(false);
                      setRejectConfirmOpen(false);
                      setConfirmError(null);
                    }}
                  >
                    {confirmOpen
                      ? "Cancel confirming"
                      : selected.state === "confirmed"
                        ? "Change label or status"
                        : "Confirm this cluster"}
                  </button>
                  <button
                    type="button"
                    className={styles.secondaryButton}
                    disabled={selected.state === "rejected"}
                    onClick={() => {
                      setRejectConfirmOpen((v) => !v);
                      setConfirmOpen(false);
                      setSplitOpen(false);
                      setRejectError(null);
                    }}
                  >
                    {selected.state === "rejected"
                      ? "Rejected"
                      : rejectConfirmOpen ? "Cancel rejecting" : "Reject this cluster"}
                  </button>
                  <button
                    type="button"
                    aria-controls={splitOpen ? "split-form" : undefined}
                    className={styles.secondaryButton}
                    onClick={() => {
                      setSplitOpen((v) => !v);
                      setConfirmOpen(false);
                      setRejectConfirmOpen(false);
                      setSplitError(null);
                      setCheckedResponseIds(new Set());
                    }}
                  >
                    {splitOpen ? "Cancel split" : "Split off some responses"}
                  </button>
                  {nextUnreviewed && !anyFormOpen && (
                    <button
                      type="button"
                      className={styles.textButton}
                      onClick={() => {
                        selectCluster(nextUnreviewed.id);
                        window.setTimeout(() => detailHeadingRef.current?.focus(), 0);
                      }}
                    >
                      Next unreviewed cluster
                    </button>
                  )}
                </div>

                {rejectConfirmOpen && (
                  <div className={styles.inlineForm}>
                    <p className={styles.confirmQuestion}>
                      Reject {quote(clusterDisplayLabel(selected))}?
                    </p>
                    <p className={styles.fieldHint}>
                      This sets the AI&apos;s grouping aside. Its{" "}
                      {plural(selected.members.length, "response stays", "responses stay")} listed here
                      as Review required until you move them or confirm this cluster.
                    </p>
                    {rejectError && <p role="alert" className={styles.error}>{rejectError}</p>}
                    <div className={styles.actionRow}>
                      <button
                        type="button"
                        className={styles.button}
                        aria-disabled={rejectPending || undefined}
                        onClick={() => { if (!rejectPending) void handleReject(); }}
                      >
                        {rejectPending ? "Rejecting…" : "Reject cluster"}
                      </button>
                      <button
                        type="button"
                        className={styles.secondaryButton}
                        onClick={() => setRejectConfirmOpen(false)}
                      >
                        Keep cluster
                      </button>
                    </div>
                  </div>
                )}

                {confirmOpen && (
                  <form id="confirm-form" onSubmit={handleConfirmSubmit} className={styles.inlineForm}>
                    <div className={styles.field}>
                      <label htmlFor="confirm-label" className={styles.label}>
                        Label for this cluster
                      </label>
                      <input
                        id="confirm-label"
                        name="label"
                        type="text"
                        required
                        defaultValue={selected.instructorLabel ?? selected.modelLabel}
                        aria-describedby="confirm-label-hint"
                        className={styles.input}
                      />
                      <p id="confirm-label-hint" className={styles.fieldHint}>
                        Starts from the AI-suggested label. Rewrite it in your own words.
                      </p>
                    </div>

                    {/* No default selection from the model: the instructor
                        decides which status this cluster demonstrates. An
                        earlier instructor choice is pre-selected. */}
                    <fieldset className={styles.fieldset}>
                      <legend className={styles.legendTitle}>
                        What does this cluster demonstrate?
                      </legend>
                      <p className={styles.fieldHint}>
                        Statuses describe the evidence in these responses, not a student&apos;s ability.
                      </p>
                      <div className={styles.radioGrid}>
                        {STATUS_OPTIONS.map((option) => (
                          <div key={option.value} className={styles.radioCard}>
                            <input
                              id={`status-${option.value}`}
                              type="radio"
                              name="status"
                              value={option.value}
                              required
                              aria-describedby={`status-hint-${option.value}`}
                              defaultChecked={selected.confirmedStatus === option.value}
                            />
                            <label htmlFor={`status-${option.value}`} className={styles.radioLabel}>
                              {option.label}
                            </label>
                            <p id={`status-hint-${option.value}`} className={styles.radioHint}>
                              {option.hint}
                            </p>
                          </div>
                        ))}
                      </div>
                    </fieldset>

                    {confirmError && (
                      <p role="alert" className={styles.error}>
                        {confirmError}
                      </p>
                    )}

                    <button
                      type="submit"
                      aria-disabled={confirmPending || undefined}
                      className={styles.button}
                      onClick={(event) => { if (confirmPending) event.preventDefault(); }}
                    >
                      {confirmPending ? "Confirming…" : "Confirm cluster"}
                    </button>
                  </form>
                )}

                {splitOpen && (
                  <form id="split-form" onSubmit={handleSplitSubmit} className={styles.inlineForm}>
                    <p className={styles.fieldHint}>
                      Tick &ldquo;Include in the new cluster&rdquo; on each response below, then name
                      the new cluster. {checkedResponseIds.size} selected.
                    </p>
                    <div className={styles.field}>
                      <label htmlFor="split-label" className={styles.label}>
                        Label for the new cluster
                      </label>
                      <input id="split-label" name="newLabel" type="text" required className={styles.input} />
                    </div>
                    {splitError && (
                      <p role="alert" className={styles.error}>
                        {splitError}
                      </p>
                    )}
                    <button
                      type="submit"
                      aria-disabled={splitPending || undefined}
                      className={styles.button}
                      onClick={(event) => { if (splitPending) event.preventDefault(); }}
                    >
                      {splitPending ? "Splitting…" : "Split into a new cluster"}
                    </button>
                  </form>
                )}

                {otherClusters.length > 0 && (
                  <form onSubmit={handleMergeSubmit} className={styles.mergeForm}>
                    <div className={styles.mergeField}>
                      <label htmlFor="merge-target" className={styles.label}>
                        Merge this cluster into
                      </label>
                      <select
                        id="merge-target"
                        required
                        className={styles.select}
                        value={mergeTargetId}
                        onChange={(event) => {
                          setMergeTargetId(event.target.value);
                          setMergeConfirmOpen(false);
                        }}
                      >
                        <option value="">Choose a cluster</option>
                        {otherClusters.map((c) => (
                          <option key={c.id} value={c.id}>
                            {clusterDisplayLabel(c)}
                          </option>
                        ))}
                      </select>
                    </div>
                    {!mergeConfirmOpen && (
                      <button type="submit" className={styles.secondaryButton}>
                        Merge
                      </button>
                    )}
                    {mergeConfirmOpen && mergeTarget && (
                      <div className={styles.mergeConfirm}>
                        <p className={styles.confirmQuestion}>
                          Merge {quote(clusterDisplayLabel(selected))} into{" "}
                          {quote(clusterDisplayLabel(mergeTarget))}?
                        </p>
                        <p className={styles.fieldHint}>
                          Its {plural(selected.members.length, "response moves", "responses move")} into
                          the other cluster, this cluster is removed, and the combined cluster returns to
                          Not yet reviewed. This cannot be undone.
                        </p>
                        <div className={styles.actionRow}>
                          <button
                            type="button"
                            className={styles.button}
                            aria-disabled={mergePending || undefined}
                            onClick={() => { if (!mergePending) void handleMergeConfirmed(); }}
                          >
                            {mergePending ? "Merging…" : "Merge clusters"}
                          </button>
                          <button
                            type="button"
                            className={styles.secondaryButton}
                            onClick={() => setMergeConfirmOpen(false)}
                          >
                            Keep separate
                          </button>
                        </div>
                      </div>
                    )}
                    {mergeError && (
                      <p role="alert" className={styles.error}>
                        {mergeError}
                      </p>
                    )}
                  </form>
                )}
              </section>

              <div className={styles.listIntro}>
                <h3 ref={responsesHeadingRef} tabIndex={-1} className={styles.listHeading}>
                  Responses in this cluster ({selected.members.length})
                </h3>
                <p className={styles.listNote}>
                  Highlighted text is the excerpt the AI selected as evidence, shown inside the full
                  response. Moving a response returns the clusters it leaves and joins to Not yet
                  reviewed.
                </p>
              </div>
              {selected.members.length === 0 ? (
                <p className={styles.emptyPanel}>
                  No responses remain in this cluster. Merge it into another cluster or reject it.
                </p>
              ) : (
                <ul className={styles.responseList}>
                  {selected.members.map((member, index) => (
                    <ResponseCard
                      key={member.memberId}
                      index={index}
                      total={selected.members.length}
                      member={member}
                    >
                      <div className={styles.cardControls}>
                        {splitOpen && (
                          <label className={styles.splitCheck}>
                            <input
                              type="checkbox"
                              checked={checkedResponseIds.has(member.responseId)}
                              onChange={(event) => {
                                setCheckedResponseIds((prev) => {
                                  const next = new Set(prev);
                                  if (event.target.checked) next.add(member.responseId);
                                  else next.delete(member.responseId);
                                  return next;
                                });
                              }}
                            />
                            Include in the new cluster
                          </label>
                        )}
                        <MoveToClusterSelect
                          runId={runId}
                          member={member}
                          clusters={clusters}
                          currentClusterId={selected.id}
                          onMoved={(message, nextUndo) => handleMoved(message, nextUndo, false)}
                        />
                      </div>
                    </ResponseCard>
                  ))}
                </ul>
              )}
            </>
          ) : clusters.length === 0 ? (
            <div className={styles.emptyPanel}>
              <h2 className={styles.panelHeading}>No clusters to review</h2>
              <p>
                The analysis finished without suggesting any groups. Review the unclustered
                responses below individually. They remain &ldquo;Review required&rdquo; until you
                make an instructor decision.
              </p>
            </div>
          ) : (
            <p className={styles.emptyPanel}>Select a cluster to review its responses.</p>
          )}
        </section>
      </div>

      <section aria-labelledby="unclustered-heading" className={styles.unclustered}>
        <h2
          id="unclustered-heading"
          ref={unclusteredHeadingRef}
          tabIndex={-1}
          className={styles.columnHeading}
        >
          Unclustered
        </h2>
        <p className={styles.unclusteredCount}>
          {unclustered.length} {unclustered.length === 1 ? "response has" : "responses have"} not
          been grouped into a cluster.
        </p>
        <p className={styles.unclusteredExplainer}>
          These responses are ungrouped. Place a response into a cluster only when
          its reasoning fits, or leave it here and
          it stays &ldquo;Review required.&rdquo; This run cannot be marked reviewed while any
          response remains here, unless you explicitly dismiss the bucket below.
        </p>
        {unclustered.length > 0 ? (
          <ul className={styles.responseList}>
            {unclustered.map((member, index) => (
              <ResponseCard
                key={member.memberId}
                index={index}
                total={unclustered.length}
                member={member}
                unclustered
              >
                <div className={styles.cardControls}>
                  <MoveToClusterSelect
                    runId={runId}
                    member={member}
                    clusters={clusters}
                    currentClusterId={null}
                    onMoved={(message, nextUndo) => handleMoved(message, nextUndo, true)}
                  />
                </div>
              </ResponseCard>
            ))}
          </ul>
        ) : (
          <p className={styles.emptyPanel}>Every response is in a cluster. Nothing is waiting here.</p>
        )}
      </section>

      <section aria-labelledby="finish-heading" className={styles.markReviewed}>
        <h2 id="finish-heading" ref={finishHeadingRef} tabIndex={-1} className={styles.columnHeading}>
          Finish this review
        </h2>
        <p className={styles.panelHint}>
          Marking the run reviewed records that you have looked at every cluster. You can still
          change decisions afterwards.
        </p>
        {unclustered.length > 0 && (
          <p id="mark-reviewed-hint" className={styles.hint}>
            This run cannot be marked reviewed while {unclustered.length}{" "}
            {unclustered.length === 1 ? "response is" : "responses are"} unclustered. Place them
            above, or dismiss the bucket explicitly.
          </p>
        )}
        <div className={styles.actionRow}>
          {unclustered.length > 0 && (
            <a href="#unclustered-heading" className={styles.linkButton}>
              Go to unclustered responses
            </a>
          )}
          <button
            type="button"
            aria-disabled={unclustered.length > 0 || markPending || undefined}
            aria-describedby={unclustered.length > 0 ? "mark-reviewed-hint" : undefined}
            className={styles.button}
            onClick={(event) => {
              if (unclustered.length > 0 || markPending) {
                event.preventDefault();
                return;
              }
              void handleMarkReviewed(false);
            }}
          >
            {markPending ? "Marking reviewed…" : "Mark reviewed"}
          </button>
          {unclustered.length > 0 && (
            <button
              type="button"
              className={styles.secondaryButton}
              aria-disabled={markPending || undefined}
              onClick={() => { if (!markPending) void handleMarkReviewed(true); }}
            >
              Dismiss the remaining {unclustered.length} and mark reviewed
            </button>
          )}
        </div>
        {markError && <p role="alert" className={styles.error}>{markError}</p>}
      </section>
    </div>
  );
}
