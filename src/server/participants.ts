import { createHash, randomBytes, randomInt } from "node:crypto";
import { and, asc, eq, isNull } from "drizzle-orm";
import { db } from "@/db/client";
import {
  checkpoints, consentEvents, courses, participants, questions, responses,
} from "@/db/schema";
import { recordAudit } from "./audit";
import { log } from "./log";
import { MAX_ANSWER_LENGTH } from "@/content/limits";
import { latestConsentFor } from "./consent";

function hashToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

async function participantFor(rawToken: string) {
  if (!rawToken) return null;
  return db.query.participants.findFirst({
    where: eq(participants.linkTokenHash, hashToken(rawToken)),
  });
}

/**
 * Every participant-link generation is one locking mutator, following the
 * exact pattern documented in `src/server/checkpoints.ts`: a single
 * joined `SELECT ... FOR UPDATE` establishes existence, ownership, and
 * current status together, and the whole batch of inserts happens inside
 * that same transaction. Two callers racing (a double-clicked "generate
 * links" button, or a regenerate after some participants were deleted)
 * serialise on the checkpoint row lock instead of both reading the same
 * "existing" snapshot and colliding on `participants_label_per_checkpoint`.
 *
 * Labels are allocated from the highest existing label, not a row count:
 * a count restarts inside an already-used range the moment any row has
 * ever been deleted, which is exactly the case a regenerate-after-delete
 * hits.
 */
export async function generateParticipantLinks(
  instructorId: string,
  checkpointId: string,
  count: number,
): Promise<{ label: string; url: string }[]> {
  const base = process.env.APP_URL ?? "http://localhost:3000";

  const links = await db.transaction(async (tx) => {
    const locked = await tx
      .select({ checkpoint: checkpoints })
      .from(checkpoints)
      .innerJoin(courses, eq(checkpoints.courseId, courses.id))
      .where(and(eq(checkpoints.id, checkpointId), eq(courses.instructorId, instructorId)))
      .for("update", { of: checkpoints })
      .limit(1);
    if (locked.length === 0) throw new Error("checkpoint not found");
    const checkpoint = locked[0].checkpoint;
    if (checkpoint.status !== "published") {
      throw new Error("checkpoint must be published before links are generated");
    }

    const existing = await tx.select({ label: participants.label }).from(participants)
      .where(eq(participants.checkpointId, checkpointId));
    const maxLabel = existing.reduce((max, row) => {
      const match = /^P-(\d+)$/.exec(row.label);
      return match ? Math.max(max, Number(match[1])) : max;
    }, 0);

    const result: { label: string; url: string }[] = [];
    for (let i = 0; i < count; i += 1) {
      const label = `P-${String(maxLabel + i + 1).padStart(3, "0")}`;
      const token = randomBytes(24).toString("base64url");
      await tx.insert(participants).values({
        checkpointId, label, linkTokenHash: hashToken(token),
      });
      result.push({ label, url: `${base}/c/${token}` });
    }
    return result;
  });

  await recordAudit({
    actorType: "instructor", actorId: instructorId,
    action: "participant_links.generated",
    subjectType: "checkpoint", subjectId: checkpointId,
    metadata: { count },
  });

  // The raw tokens exist only in this return value. They are never stored,
  // never logged, and cannot be recovered — a lost link needs a new one.
  return links;
}

/**
 * F7: returns exactly what the student page needs, never the checkpoint's
 * own `accessToken` (an instructor-facing secret) or its `assignmentText`
 * (not part of this contract's shape). Widen this deliberately if a later
 * task needs another field — don't let a `select()` default expand it back.
 */
export async function openParticipantLink(rawToken: string): Promise<{
  participant: { id: string; label: string };
  checkpoint: { id: string; consentVersion: string };
  questions: { id: string; kind: string; text: string }[];
} | null> {
  const participant = await participantFor(rawToken);
  if (!participant || participant.linkConsumedAt !== null) return null;

  const checkpoint = await db.query.checkpoints.findFirst({
    where: and(eq(checkpoints.id, participant.checkpointId), eq(checkpoints.status, "published")),
  });
  if (!checkpoint) return null;

  const questionRows = await db.select({
    id: questions.id, kind: questions.kind, text: questions.text,
  }).from(questions)
    .where(eq(questions.checkpointId, checkpoint.id))
    .orderBy(asc(questions.position));

  return {
    participant: { id: participant.id, label: participant.label },
    checkpoint: { id: checkpoint.id, consentVersion: checkpoint.consentVersion },
    questions: questionRows,
  };
}

/**
 * F2: a consent decision on a link whose checkpoint is no longer
 * `published`, or whose link has already been consumed, is treated
 * identically to a token that never existed — same "invalid" result, no
 * distinction a caller (or the page built on it) could turn into an
 * oracle for "this token existed" versus "it never did".
 */
export async function recordConsent(
  rawToken: string,
  input: { instructional: boolean; research: boolean },
): Promise<"ok" | "declined" | "invalid"> {
  const participant = await participantFor(rawToken);
  if (!participant || participant.linkConsumedAt !== null) return "invalid";

  const checkpoint = await db.query.checkpoints.findFirst({
    where: and(eq(checkpoints.id, participant.checkpointId), eq(checkpoints.status, "published")),
  });
  if (!checkpoint) return "invalid";

  const declined = !input.instructional;
  await db.insert(consentEvents).values({
    participantId: participant.id,
    consentVersion: checkpoint.consentVersion,
    instructionalConsent: input.instructional,
    researchConsent: input.instructional ? input.research : false,
    declined,
  });

  return declined ? "declined" : "ok";
}

function completionCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join("");
}

/**
 * F1: `answers` is entirely client-controlled and is trusted for nothing
 * beyond its shape. Before anything is written, every `questionId` is
 * checked against this checkpoint's own question set (never a global
 * lookup — a question id from a different instructor's checkpoint fails
 * here rather than satisfying the `responses.questionId` foreign key),
 * the set of ids must match exactly (no missing, duplicate, or extra
 * question), and every answer's text must be non-empty and within
 * `MAX_ANSWER_LENGTH`. All of this happens before the checkpoint is
 * touched, so a rejected submission writes no row and leaves the link
 * unconsumed — a rejected student keeps a usable link rather than having
 * it burned by a malformed request.
 *
 * F2: also refuses to submit into a checkpoint that is no longer
 * `published`, matching `openParticipantLink`'s own check.
 *
 * F3: consent is evaluated latest-wins — the participant's most recently
 * recorded consent event, not merely "does a consenting row exist
 * anywhere" — so a consent later reversed by a decline is honoured.
 *
 * F8: the guarded UPDATE runs before any response is inserted, and its
 * returned row count is checked. Zero rows means the link was consumed by
 * a concurrent request (or a retry racing itself); that is treated as
 * already-submitted rather than minting and returning a fresh completion
 * code for a submission that never actually landed.
 */
export async function submitResponses(
  rawToken: string,
  answers: { questionId: string; text: string }[],
): Promise<{ completionCode: string } | null> {
  const participant = await participantFor(rawToken);
  if (!participant || participant.linkConsumedAt !== null) return null;

  const checkpoint = await db.query.checkpoints.findFirst({
    where: and(eq(checkpoints.id, participant.checkpointId), eq(checkpoints.status, "published")),
  });
  if (!checkpoint) return null;

  // M1: "latest consent wins" is the shared policy in src/server/consent.ts
  // -- see that module for why this used to be a second, independent
  // implementation of the same rule.
  const latestConsent = await latestConsentFor(participant.id);
  if (!latestConsent || !latestConsent.instructionalConsent) {
    throw new Error("cannot submit without instructional consent");
  }

  const checkpointQuestions = await db.select({ id: questions.id }).from(questions)
    .where(eq(questions.checkpointId, checkpoint.id));
  const validIds = new Set(checkpointQuestions.map((q) => q.id));

  if (answers.length !== validIds.size) {
    throw new Error("answers must cover exactly this checkpoint's own questions");
  }
  const seen = new Set<string>();
  for (const answer of answers) {
    if (!validIds.has(answer.questionId) || seen.has(answer.questionId)) {
      throw new Error("answers must cover exactly this checkpoint's own questions");
    }
    seen.add(answer.questionId);
    if (answer.text.trim().length === 0) {
      throw new Error("an answer cannot be empty");
    }
    if (answer.text.length > MAX_ANSWER_LENGTH) {
      throw new Error(`an answer cannot be longer than ${MAX_ANSWER_LENGTH} characters`);
    }
  }

  const code = completionCode();
  let alreadySubmitted = false;

  await db.transaction(async (tx) => {
    const updated = await tx.update(participants).set({
      linkConsumedAt: new Date(), submittedAt: new Date(), completionCode: code,
    }).where(and(eq(participants.id, participant.id), isNull(participants.linkConsumedAt)))
      .returning();

    if (updated.length === 0) {
      alreadySubmitted = true;
      return;
    }

    for (const answer of answers) {
      await tx.insert(responses).values({
        participantId: participant.id,
        questionId: answer.questionId,
        text: answer.text,
      });
    }
  });

  if (alreadySubmitted) return null;

  log("info", "checkpoint.submitted", {
    participantId: participant.id, answerCount: answers.length,
  });

  return { completionCode: code };
}
