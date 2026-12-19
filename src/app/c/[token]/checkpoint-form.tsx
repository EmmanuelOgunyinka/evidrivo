"use client";

import { useEffect, useRef, useState } from "react";
import { MAX_ANSWER_LENGTH } from "@/content/limits";
import { submitFormAction } from "./actions";
import type { FlowQuestion } from "./flow";
import { clearDraft, loadDraft, saveDraft, type DraftAnswers } from "./draft-storage";
import styles from "./checkpoint.module.css";

type Answers = DraftAnswers;
type Step = "answering" | "review" | "submitting" | "done";

// Debounce only -- this never becomes a countdown or deadline shown to the
// participant. It exists purely so localStorage isn't written on every
// keystroke.
const AUTOSAVE_DEBOUNCE_MS = 750;

// I1: below this many characters remaining, the counter's text changes
// (not just its colour -- WCAG 1.4.1) to call out that the limit is
// close, before a student is trapped at it with the generic "Something
// went wrong" error `submitFormAction` used to produce past 4000
// characters.
const REMAINING_WARNING_THRESHOLD = 200;

const KIND_LABEL: Record<string, string> = {
  explain_reasoning: "Explain your reasoning",
  diagnose_error: "Diagnose the error",
  apply_changed_scenario: "Apply to a changed scenario",
};

/**
 * The three-question checkpoint itself. Deliberately absent: any timer,
 * lockdown, `visibilitychange`/blur handler, paste blocking, or keystroke
 * capture. This is a low-stakes check-in, not a proctored exam, and
 * anything that reads as surveillance undermines that framing.
 */
export function CheckpointForm({
  token,
  questions,
  onUnavailable,
}: {
  token: string;
  questions: FlowQuestion[];
  onUnavailable: () => void;
}) {
  const [answers, setAnswers] = useState<Answers>({});
  const [step, setStep] = useState<Step>("answering");
  const [errorMessage, setErrorMessage] = useState("");
  const [completionCode, setCompletionCode] = useState("");
  const confirmationHeadingRef = useRef<HTMLHeadingElement>(null);
  const restoredRef = useRef(false);

  // Restore a locally-saved draft once, after mount. Left as an empty
  // object during server rendering and the first client render so there
  // is nothing for hydration to mismatch against.
  useEffect(() => {
    if (restoredRef.current) return;
    restoredRef.current = true;
    let cancelled = false;
    void loadDraft(token).then((draft) => {
      if (!cancelled) setAnswers(draft);
    });
    return () => {
      cancelled = true;
    };
  }, [token]);

  // Debounced autosave to localStorage only. Nothing here ever reaches the
  // server -- the only network call this form ever makes is the single
  // submit below.
  useEffect(() => {
    if (!restoredRef.current) return;
    const timer = setTimeout(() => {
      void saveDraft(token, answers);
    }, AUTOSAVE_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [token, answers]);

  // Move focus to the confirmation heading once the submission succeeds,
  // so a screen-reader or keyboard user lands on the result instead of
  // wherever focus happened to be on the review screen.
  useEffect(() => {
    if (step === "done") confirmationHeadingRef.current?.focus();
  }, [step]);

  const allAnswered = questions.every((q) => (answers[q.id] ?? "").trim().length > 0);

  async function handleSubmit(): Promise<void> {
    setStep("submitting");
    setErrorMessage("");
    const result = await submitFormAction(
      token,
      questions.map((q) => ({ questionId: q.id, text: answers[q.id] ?? "" })),
    );
    if (result.status === "ok") {
      void clearDraft(token);
      setCompletionCode(result.completionCode);
      setStep("done");
      return;
    }
    if (result.status === "unavailable") {
      void clearDraft(token);
      onUnavailable();
      return;
    }
    setErrorMessage(result.message);
    setStep("review");
  }

  if (step === "done") {
    return (
      <div className={styles.notice}>
        {/* tabIndex={-1} makes this focusable programmatically without
            adding it to the normal tab order. */}
        <h1 tabIndex={-1} ref={confirmationHeadingRef} className={styles.title}>
          You&apos;re done
        </h1>
        <p>Your answers have been submitted. Save this completion code for your records:</p>
        <p className={styles.completionCode}>{completionCode}</p>
      </div>
    );
  }

  if (step === "review" || step === "submitting") {
    return (
      <div>
        <h1 className={styles.title}>Review your answers</h1>
        <p className={styles.hint}>
          Check your answers below. You can go back and change anything -- nothing has been sent
          yet.
        </p>
        <ol className={styles.questionList}>
          {questions.map((q) => (
            <li key={q.id} className={styles.questionCard}>
              <p className={styles.questionKind}>{KIND_LABEL[q.kind] ?? q.kind}</p>
              <p>{q.text}</p>
              <p className={styles.reviewAnswer}>{answers[q.id]}</p>
            </li>
          ))}
        </ol>
        {errorMessage && (
          <p role="alert" className={styles.error}>
            {errorMessage}
          </p>
        )}
        <div className={styles.reviewActions}>
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={() => setStep("answering")}
          >
            Back and edit
          </button>
          <button
            type="button"
            aria-disabled={step === "submitting"}
            aria-describedby={step === "submitting" ? "submit-pending-hint" : undefined}
            className={styles.button}
            onClick={(event) => {
              if (step === "submitting") {
                event.preventDefault();
                return;
              }
              void handleSubmit();
            }}
          >
            {step === "submitting" ? "Submitting…" : "Submit"}
          </button>
        </div>
        {step === "submitting" && (
          <p id="submit-pending-hint" className={styles.hint}>
            Submitting your answers…
          </p>
        )}
      </div>
    );
  }

  return (
    <div>
      <h1 className={styles.title}>Answer these three questions</h1>
      {questions.map((q) => {
        const value = answers[q.id] ?? "";
        const remaining = MAX_ANSWER_LENGTH - value.length;
        const nearLimit = remaining <= REMAINING_WARNING_THRESHOLD;
        const counterId = `answer-${q.id}-counter`;
        return (
          <div key={q.id} className={styles.field}>
            <label htmlFor={`answer-${q.id}`} className={styles.label}>
              {KIND_LABEL[q.kind] ?? q.kind}: {q.text}
            </label>
            <textarea
              id={`answer-${q.id}`}
              className={styles.textarea}
              maxLength={MAX_ANSWER_LENGTH}
              aria-describedby={counterId}
              value={value}
              onChange={(event) => {
                const { value } = event.target;
                setAnswers((prev) => ({ ...prev, [q.id]: value }));
              }}
            />
            {/* I1: text-based, not colour-only (WCAG 1.4.1) -- the wording
                itself changes when the limit is close, and `aria-live`
                means a screen-reader user hears that change without
                having to re-visit this field. `aria-describedby` above
                also lets a screen-reader user reach this count on demand
                from the textarea itself. */}
            <p
              id={counterId}
              role="status"
              aria-live="polite"
              className={nearLimit ? `${styles.charCount} ${styles.charCountWarning}` : styles.charCount}
            >
              {nearLimit
                ? `${remaining} characters left of the ${MAX_ANSWER_LENGTH}-character limit.`
                : `${value.length} / ${MAX_ANSWER_LENGTH} characters`}
            </p>
          </div>
        );
      })}
      <button
        type="button"
        aria-disabled={!allAnswered}
        aria-describedby={!allAnswered ? "review-hint" : undefined}
        className={styles.button}
        onClick={(event) => {
          if (!allAnswered) {
            event.preventDefault();
            return;
          }
          setStep("review");
        }}
      >
        Review before submitting
      </button>
      {!allAnswered && (
        <p id="review-hint" className={styles.hint}>
          Answer all three questions to continue.
        </p>
      )}
    </div>
  );
}
