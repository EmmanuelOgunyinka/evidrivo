"use client";

import { useActionState, useEffect } from "react";
import type { ConsentContent } from "@/content/consent";
import { consentFormAction, declineFormAction, type ConsentResult } from "./actions";
import styles from "./checkpoint.module.css";

const INITIAL: ConsentResult | null = null;

/**
 * The two consents are rendered as visibly distinct controls on purpose:
 * instructional consent is a single required checkbox inline with the
 * "Continue" button, and research consent lives in its own `<fieldset>`
 * with its own legend, spelling out that declining changes nothing about
 * the check or the grade and that the instructor is never told who
 * declined. Do not merge these into one control or one form field --
 * the separation is the point.
 */
export function Consent({
  token,
  consentVersion,
  consent,
  onAgreed,
  onDeclined,
  onUnavailable,
}: {
  token: string;
  consentVersion: string;
  consent: ConsentContent;
  onAgreed: () => void;
  onDeclined: () => void;
  onUnavailable: () => void;
}) {
  const boundAgree = consentFormAction.bind(null, token);
  const boundDecline = declineFormAction.bind(null, token);
  const [agreeState, agreeAction, agreePending] = useActionState(boundAgree, INITIAL);
  const [declineState, declineAction, declinePending] = useActionState(boundDecline, INITIAL);

  useEffect(() => {
    if (!agreeState) return;
    if (agreeState.status === "ok") onAgreed();
    else if (agreeState.status === "declined") onDeclined();
    else onUnavailable();
  }, [agreeState, onAgreed, onDeclined, onUnavailable]);

  useEffect(() => {
    if (!declineState) return;
    if (declineState.status === "unavailable") onUnavailable();
    else onDeclined();
  }, [declineState, onDeclined, onUnavailable]);

  const sections = [
    consent.purpose, consent.voluntary, consent.dataCollected, consent.aiProvider,
    consent.whoCanSee, consent.notGraded, consent.retention, consent.contactAndWithdrawal,
    consent.independentContact, consent.limitations, consent.researchNotice,
  ];

  return (
    <div>
      <h1 className={styles.title}>Before you begin</h1>
      {sections.map((section) => (
        <section key={section.heading} className={styles.consentSection}>
          <h2 className={styles.sectionTitle}>{section.heading}</h2>
          <p>{section.body}</p>
        </section>
      ))}
      <p className={styles.hint}>Consent document version: {consentVersion}</p>

      <form action={agreeAction} className={styles.form}>
        <div className={styles.checkboxField}>
          <input
            type="checkbox"
            id="instructional-consent"
            name="instructional"
            required
            className={styles.checkbox}
          />
          <label htmlFor="instructional-consent" className={styles.label}>
            I agree to take part in this check-in, as described above.
          </label>
        </div>

        <fieldset className={styles.fieldset}>
          <legend className={styles.legend}>Optional: research use</legend>
          <div className={styles.checkboxField}>
            <input
              type="checkbox"
              id="research-consent"
              name="research"
              className={styles.checkbox}
            />
            <label htmlFor="research-consent" className={styles.label}>
              I also agree to let my anonymous answers be used for research on how{" "}
              {consent.version === "v1" ? "ProofLoop" : "Evidrivo"} works.
            </label>
          </div>
          <p className={styles.hint}>
            This is a separate, optional choice. Choosing no changes nothing about this check or
            your grade, and your instructor is never told which way you answered.
          </p>
        </fieldset>

        <button
          type="submit"
          aria-disabled={agreePending}
          aria-describedby={agreePending ? "agree-pending-hint" : undefined}
          className={styles.button}
          onClick={(event) => {
            if (agreePending) event.preventDefault();
          }}
        >
          {agreePending ? "Recording…" : "Continue"}
        </button>
        {agreePending && (
          <p id="agree-pending-hint" className={styles.hint}>
            Recording your consent…
          </p>
        )}
      </form>

      <form action={declineAction} className={styles.declineForm}>
        <button
          type="submit"
          aria-disabled={declinePending}
          aria-describedby={declinePending ? "decline-pending-hint" : undefined}
          className={styles.secondaryButton}
          onClick={(event) => {
            if (declinePending) event.preventDefault();
          }}
        >
          {declinePending ? "Recording…" : "I do not want to take part"}
        </button>
        {declinePending && (
          <p id="decline-pending-hint" className={styles.hint}>
            Recording your choice…
          </p>
        )}
      </form>
    </div>
  );
}
