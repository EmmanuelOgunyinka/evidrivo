"use client";

import { useState } from "react";
import type { ConsentContent } from "@/content/consent";
import { LINK_UNAVAILABLE_MESSAGE } from "./messages";
import { Consent } from "./consent";
import { CheckpointForm } from "./checkpoint-form";
import { clearDraft } from "./draft-storage";
import styles from "./checkpoint.module.css";

export interface FlowQuestion {
  id: string;
  kind: string;
  text: string;
}

type Step = "consent" | "checkpoint" | "declined" | "unavailable";

/**
 * Client-side step controller for the whole /c/[token] page. `page.tsx`
 * itself has to stay a server component (it awaits `openParticipantLink`),
 * so the step state that carries a participant from consent through to a
 * submitted checkpoint -- and the one shared live region announcing each
 * transition -- lives here instead of being split across the individual
 * step components.
 */
export function Flow({
  token,
  consentVersion,
  consent,
  questions,
}: {
  token: string;
  consentVersion: string;
  consent: ConsentContent;
  questions: FlowQuestion[];
}) {
  const [step, setStep] = useState<Step>("consent");
  const [liveMessage, setLiveMessage] = useState("");

  return (
    <>
      {/* Always present in the DOM, before any content is ever put into
          it, so a screen reader is already watching this node by the time
          a step transition gives it something to announce. */}
      <div role="status" aria-live="polite" className={styles.visuallyHidden}>
        {liveMessage}
      </div>

      {step === "consent" && (
        <Consent
          token={token}
          consentVersion={consentVersion}
          consent={consent}
          onAgreed={() => {
            setLiveMessage("Consent recorded. Loading the check-in.");
            setStep("checkpoint");
          }}
          onDeclined={() => {
            // F5: a participant can reach this a second time after already
            // typing (and autosaving) answers on an earlier visit to the
            // same link -- e.g. they agreed, typed, closed the tab, then
            // reopened the link and this time declined. The draft must not
            // outlive that decline.
            void clearDraft(token);
            setLiveMessage("Your choice not to take part has been recorded.");
            setStep("declined");
          }}
          onUnavailable={() => {
            void clearDraft(token);
            setLiveMessage(LINK_UNAVAILABLE_MESSAGE);
            setStep("unavailable");
          }}
        />
      )}

      {step === "checkpoint" && (
        <CheckpointForm
          token={token}
          questions={questions}
          onUnavailable={() => {
            void clearDraft(token);
            setLiveMessage(LINK_UNAVAILABLE_MESSAGE);
            setStep("unavailable");
          }}
        />
      )}

      {step === "declined" && (
        <div className={styles.notice}>
          <h1 className={styles.title}>Thanks for letting us know</h1>
          <p>
            You&apos;ve chosen not to take part. Nothing further is required from you, and this
            has no effect on your grade. You can close this page.
          </p>
        </div>
      )}

      {step === "unavailable" && (
        <p role="alert" className={styles.unavailable}>
          {LINK_UNAVAILABLE_MESSAGE}
        </p>
      )}
    </>
  );
}
