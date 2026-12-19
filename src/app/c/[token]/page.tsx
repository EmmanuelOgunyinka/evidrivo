import { openParticipantLink } from "@/server/participants";
import { LINK_UNAVAILABLE_MESSAGE } from "./messages";
import { getConsentContent } from "@/content/consent";
import { Flow } from "./flow";
import styles from "./checkpoint.module.css";

/**
 * The only student-facing surface in ProofLoop. Deliberately thin: fetch
 * the link once, and show one of exactly two things. On `null` -- an
 * unknown token, an already-consumed one, or a checkpoint that's no longer
 * published -- every one of those causes renders this exact same neutral
 * message. Never branch this into "link not found" vs "already used" vs
 * "checkpoint closed": that difference is precisely the oracle a stranger
 * probing links could use to learn something about the checkpoint.
 */
export default async function ParticipantCheckpointPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const opened = await openParticipantLink(token);

  if (!opened) {
    return (
      <main className={styles.page}>
        {/* F11: this renders on the very first paint, so it is not the
            kind of dynamic update `role="alert"` exists for -- screen
            readers generally do not announce alert-role content that was
            already there when the page loaded. A heading plus ordinary
            body text is both correct and sufficient here. */}
        <h1 className={styles.title}>This link is not available</h1>
        <p className={styles.unavailable}>{LINK_UNAVAILABLE_MESSAGE}</p>
      </main>
    );
  }

  return (
    <main className={styles.page}>
      <Flow
        token={token}
        consentVersion={opened.checkpoint.consentVersion}
        consent={getConsentContent(opened.checkpoint.consentVersion)}
        questions={opened.questions}
      />
    </main>
  );
}
