import { desc, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { consentEvents } from "@/db/schema";

/**
 * M1: "latest consent wins" is a POLICY, not an incidental query detail --
 * a participant can reload their link before submitting and record a
 * second consent decision (see `src/app/c/[token]/flow.tsx`), and only
 * their most recent decision is the one they actually meant. Before this
 * fix, that policy was implemented twice, independently: an
 * `ORDER BY recorded_at DESC LIMIT 1` in `src/server/participants.ts`
 * (`submitResponses`'s own consent check) and a `DISTINCT ON` subquery in
 * `src/server/export.ts` (the research-export consent gate). Neither had
 * a tiebreaker for two rows sharing an identical `recordedAt`, and having
 * the same policy written two different ways is exactly the kind of
 * thing that quietly drifts the next time one of them is touched. This
 * module is the one place "latest wins" is now encoded; every reader of
 * a participant's consent state goes through it.
 *
 * Tiebreaker: `id` descending. Two consent rows can share an identical
 * `recordedAt` (a database clock coarser than the write rate, or two
 * writes inside the same transaction), and `ORDER BY` gives no guarantee
 * about which row comes back first when its sort key ties -- the same
 * input must always produce the same answer, not one that depends on
 * whatever order Postgres happens to hand rows back in on a given day.
 * There is no column here that reflects true insertion order (`id` is a
 * random UUID, not a sequence), so this tiebreak is arbitrary rather than
 * chronologically meaningful -- but it is deterministic, which is the
 * actual requirement: a genuine simultaneous write has no meaningful
 * "later" answer to recover anyway.
 */
export interface LatestConsent {
  participantId: string;
  instructionalConsent: boolean;
  researchConsent: boolean;
}

/**
 * A reusable "latest consent per participant" subquery, for callers that
 * need it joined against other tables across many participants at once
 * (see `src/server/export.ts`'s `consentGatedResponseMatrix`). Returns a
 * fresh subquery builder on every call rather than one shared instance,
 * so two uses in the same overall query never collide on the same alias.
 */
export function latestConsentSubquery() {
  return db
    .selectDistinctOn([consentEvents.participantId], {
      participantId: consentEvents.participantId,
      instructionalConsent: consentEvents.instructionalConsent,
      researchConsent: consentEvents.researchConsent,
    })
    .from(consentEvents)
    .orderBy(consentEvents.participantId, desc(consentEvents.recordedAt), desc(consentEvents.id))
    .as("latest_consent");
}

/**
 * The single-participant form of the same policy, for a caller (like
 * `submitResponses`) that only ever needs one participant's answer, not a
 * whole checkpoint's. Built from the same subquery as
 * `latestConsentSubquery` -- not a hand-rolled `ORDER BY ... LIMIT 1` --
 * so the two call shapes can never drift apart on tiebreak behaviour.
 */
export async function latestConsentFor(participantId: string): Promise<LatestConsent | null> {
  const sub = latestConsentSubquery();
  const [row] = await db
    .select({
      participantId: sub.participantId,
      instructionalConsent: sub.instructionalConsent,
      researchConsent: sub.researchConsent,
    })
    .from(sub)
    .where(eq(sub.participantId, participantId))
    .limit(1);
  return row ?? null;
}
