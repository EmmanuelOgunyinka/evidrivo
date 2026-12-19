import { and, eq, inArray, lt } from "drizzle-orm";
import { db } from "@/db/client";
import { checkpoints, courses, participants } from "@/db/schema";
import { recordAudit } from "./audit";
import { cleanupExpiredAuthRecords } from "./auth";
import { registerHandler } from "./jobs";

/**
 * Existence + ownership in one query, same "not found, never forbidden"
 * shape every other instructor-facing mutator uses (I5, and the same
 * check `src/server/summary.ts`'s private `assertOwnsParticipant` makes
 * -- reimplemented here rather than imported, since summary.ts exports
 * no such helper and is frozen for this project phase).
 */
async function assertOwnsParticipant(instructorId: string, participantId: string): Promise<void> {
  const rows = await db
    .select({ id: participants.id })
    .from(participants)
    .innerJoin(checkpoints, eq(participants.checkpointId, checkpoints.id))
    .innerJoin(courses, eq(checkpoints.courseId, courses.id))
    .where(and(eq(participants.id, participantId), eq(courses.instructorId, instructorId)))
    .limit(1);
  if (rows.length === 0) throw new Error("participant not found");
}

/**
 * The student consent document (src/content/consent-v1.ts, "How long we
 * keep this") tells students their answers and consent choices are kept
 * until the course's end date and are then automatically and permanently
 * deleted. This is that promise's number: a checkpoint is eligible for
 * the sweep once its course's `endsOn` is more than this many days in
 * the past. Never change this without updating that copy to match.
 */
const RETENTION_DAYS = 90;

/**
 * Deletes one participant and everything that identifies them as a
 * person: their responses, their consent record, and every evidence
 * status derived from those responses. Relies on `onDelete: "cascade"`
 * for all of it (see src/db/schema.ts: `responses.participantId`,
 * `consentEvents.participantId`, `evidenceStatuses.participantId`,
 * `reviewEvents.participantId`, and `clusterMembers.responseId` via the
 * response cascade all cascade off `participants.id`) -- there is
 * nothing here to delete explicitly beyond the participant row itself.
 *
 * Deliberately does NOT touch `audit_events`: that table has no foreign
 * key to any of this precisely so the record that a deletion happened
 * outlives the data it describes (see `recordAudit` below and the last
 * two tests in tests/integration/retention.test.ts).
 *
 * `participantId` alone is the fixed interface this function is called
 * with -- by the retention sweep (system-attributed) and by a job
 * payload. `actor` is an additive, optional parameter so an
 * instructor-initiated deletion (see `requestParticipantPurge` below)
 * can still be attributed correctly in the audit trail without changing
 * that call shape.
 *
 * Never re-creates a participant with the same id afterwards -- ids are
 * always freshly generated (`participants.id` defaults to a random
 * uuid) and nothing in this codebase ever re-inserts a specific id. The
 * carry-forward logic in `src/server/review.ts` (`findCarryForwardOverride`)
 * depends on that: it identifies "the same participant" purely by id
 * matching across runs, so an id reused after a purge could otherwise
 * let a stranger's fresh evidence silently inherit a deleted student's
 * prior instructor override.
 */
export async function purgeParticipant(
  participantId: string,
  actor: { actorType: "instructor" | "system"; actorId?: string | null } = { actorType: "system" },
): Promise<void> {
  await db.transaction(async (tx) => {
    const deleted = await tx.delete(participants)
      .where(eq(participants.id, participantId))
      .returning();
    if (deleted.length === 0) return;

    // Committed in the same transaction as the delete above -- see
    // `recordAudit`'s `tx` parameter in `src/server/audit.ts`. If this
    // insert fails, the delete rolls back with it: deletion and its
    // audit record commit or fail together, never one without the
    // other. (Calling module-level `db` here instead of `tx` would
    // self-deadlock PGlite's single connection rather than error.)
    await recordAudit({
      actorType: actor.actorType,
      actorId: actor.actorId ?? null,
      action: "retention.participant_purged",
      subjectType: "participant",
      subjectId: participantId,
    }, tx);
  });
}

/**
 * Deletes an entire checkpoint's data: its objectives, questions,
 * participants, responses, consent records, analysis runs, clusters,
 * cluster members, evidence statuses, and review events. All of it
 * cascades from a single delete of the `checkpoints` row -- every table
 * in that tree references its parent with `onDelete: "cascade"`
 * (`objectives.checkpointId`, `questions.checkpointId`,
 * `participants.checkpointId`, then transitively `responses`,
 * `consentEvents`, `evidenceStatuses`, `reviewEvents` off
 * `participants.id`; `analysisRuns.questionId` off `questions.id`; and
 * `clusters.runId` / `clusterMembers.runId` / `clusterMembers.clusterId`
 * off `analysisRuns.id` / `clusters.id`).
 *
 * `audit_events` carries no foreign key to any of this, so the audit
 * event recorded below survives the purge it describes.
 */
export async function purgeCheckpoint(checkpointId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const existing = await tx.select({ id: checkpoints.id }).from(checkpoints)
      .where(eq(checkpoints.id, checkpointId)).limit(1);
    if (existing.length === 0) return;

    // Counted before the delete, for an audit record that carries a count,
    // never free text.
    const participantRows = await tx.select({ id: participants.id }).from(participants)
      .where(eq(participants.checkpointId, checkpointId));

    await tx.delete(checkpoints).where(eq(checkpoints.id, checkpointId));

    // Same transaction as the delete above -- see the note in
    // `purgeParticipant`. A failed audit insert rolls the delete back
    // with it instead of leaving an unrecorded deletion.
    await recordAudit({
      actorType: "system", action: "retention.checkpoint_purged",
      subjectType: "checkpoint", subjectId: checkpointId,
      metadata: { participantCount: participantRows.length },
    }, tx);
  });
}

/**
 * Purges every checkpoint whose course ended more than `RETENTION_DAYS`
 * days before `now`. A course with a null `endsOn` is never swept --
 * null means "no end date has been set", not "long ago" -- so it is
 * filtered out before the cutoff comparison ever runs, never treated as
 * a date that happens to compare less than the cutoff.
 *
 * `now` is a parameter (defaulting to the real current time) so a test,
 * or a future backfill script, can drive the sweep against a fixed
 * clock without waiting on real time or mutating seeded dates by more
 * than the scenario requires.
 *
 * C2 fix (task-21 review round 1): also runs the auth-record cleanup
 * (`cleanupExpiredAuthRecords` in `src/server/auth.ts`) every time this
 * sweep runs. That cleanup used to run only as a side effect of
 * `consumeMagicLink` -- someone actually clicking a magic link -- so an
 * instructor who requested a link and never clicked it (or an attacker
 * probing sign-in) left their throttle-counter row, including the IP
 * address keyed into it, in the database indefinitely. This sweep is
 * itself invoked on a schedule (the cron route enqueues a "retention"
 * job on every trigger; see `src/app/api/cron/route.ts` and
 * `docs/runbook.md`), so piggybacking the auth cleanup here is what
 * makes `docs/data-handling.md`'s "deleted automatically" claim about
 * that IP true rather than aspirational. Runs before the early return
 * below so it happens on every sweep, not only when a course is
 * actually due for deletion. Never allowed to fail the sweep --
 * `cleanupExpiredAuthRecords` already swallows and logs its own errors,
 * exactly as it does when called from the sign-in path.
 */
export async function runRetentionSweep(now: Date = new Date()): Promise<{ purgedCheckpoints: number }> {
  await cleanupExpiredAuthRecords();

  const cutoff = new Date(now.getTime() - RETENTION_DAYS * 24 * 60 * 60 * 1000);

  const dueCourses = await db.select({ id: courses.id }).from(courses)
    .where(and(
      // Drizzle's `lt` against a nullable timestamp column already
      // excludes NULL rows at the SQL level (NULL < x is unknown, never
      // true), but the intent is spelled out here rather than left to
      // rely on that implicitly.
      lt(courses.endsOn, cutoff),
    ));

  if (dueCourses.length === 0) return { purgedCheckpoints: 0 };

  const dueCourseIds = dueCourses.map((c) => c.id);
  const dueCheckpoints = await db.select({ id: checkpoints.id }).from(checkpoints)
    .where(inArray(checkpoints.courseId, dueCourseIds));

  for (const checkpoint of dueCheckpoints) {
    await purgeCheckpoint(checkpoint.id);
  }

  return { purgedCheckpoints: dueCheckpoints.length };
}

/**
 * The instructor-facing path the consent document promises exists: "If
 * you want them removed before the course's end date, ask your
 * instructor -- they are able to request that your responses be
 * deleted" (src/content/consent-v1.ts, "Questions or changing your
 * mind"). Ownership-checked exactly like every other instructor mutator
 * in this codebase -- a stranger gets "participant not found", never a
 * distinct "forbidden" response that would confirm the id exists.
 *
 * The caller (a server action backing a UI confirmation step) is
 * responsible for making sure the instructor has explicitly confirmed
 * this is irreversible before calling it; this function itself performs
 * no additional confirmation of its own.
 */
export async function requestParticipantPurge(
  instructorId: string,
  participantId: string,
): Promise<void> {
  await assertOwnsParticipant(instructorId, participantId);
  await purgeParticipant(participantId, { actorType: "instructor", actorId: instructorId });
}

registerHandler("retention", async () => {
  await runRetentionSweep();
});
