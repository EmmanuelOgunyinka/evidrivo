"use client";

import { useActionState } from "react";
import { approveAction } from "./actions";
import styles from "./author.module.css";

const KIND_LABEL: Record<string, string> = {
  explain_reasoning: "Explain reasoning",
  diagnose_error: "Diagnose the error",
  apply_changed_scenario: "Apply to a changed scenario",
};

export interface QuestionFormValue {
  id: string;
  kind: string;
  text: string;
  approved: boolean;
  provenance: string;
}

export function QuestionForm({
  checkpointId,
  question,
}: {
  checkpointId: string;
  question: QuestionFormValue;
}) {
  const boundAction = approveAction.bind(null, checkpointId, question.id);
  const [state, action, pending] = useActionState(boundAction, {} as never);

  // Conveyed as text, not colour: "Draft" before approval, then "Edited"
  // or "Approved" depending on how the approved text compares to what the
  // model drafted.
  const stateLabel = !question.approved
    ? "Draft"
    : question.provenance === "edited"
    ? "Edited"
    : "Approved";

  return (
    <form action={action}>
      <p className={styles.questionKind}>{KIND_LABEL[question.kind] ?? question.kind}</p>
      <p className={styles.questionState}>Status: {stateLabel}</p>
      <label htmlFor={`text-${question.id}`} className={styles.label}>
        Question text
      </label>
      <textarea
        id={`text-${question.id}`}
        name="finalText"
        defaultValue={question.text}
        required
        className={styles.textarea}
      />
      {state && "error" in state && (
        <p role="alert" className={styles.error}>
          {state.error}
        </p>
      )}
      <button type="submit" disabled={pending} className={styles.button}>
        {pending ? "Approving…" : "Approve this question"}
      </button>
    </form>
  );
}
