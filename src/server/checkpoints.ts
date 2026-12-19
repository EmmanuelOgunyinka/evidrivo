import { randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/db/client";
import { checkpoints, courses, objectives, questions } from "@/db/schema";
import { SESSION_COOKIE, checkAndRecordThrottleHit, getSessionInstructor } from "./auth";
import { recordAudit } from "./audit";
import { enqueue } from "./jobs";
// Job handlers register as an import side effect. Anything that enqueues an
// "analysis" job (closeCheckpoint, below) must import this module so the
// handler is registered before the job is picked up.
import "@/server/analysis";
import { getProvider } from "@/providers";
import { CURRENT_CONSENT_VERSION } from "@/content/consent";
import type { ModelProvider } from "@/assessment-engine/provider";

export async function requireInstructor(): Promise<{ id: string; email: string }> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const instructor = await getSessionInstructor(token);
  if (!instructor) redirect("/sign-in");
  return instructor;
}

/**
 * Ownership check for every instructor-facing read and write.
 * Throws "not found" rather than "forbidden" so a stranger cannot
 * confirm that a checkpoint id exists.
 */
export async function assertOwnsCheckpoint(
  instructorId: string,
  checkpointId: string,
): Promise<void> {
  const rows = await db
    .select({ id: checkpoints.id })
    .from(checkpoints)
    .innerJoin(courses, eq(checkpoints.courseId, courses.id))
    .where(and(eq(checkpoints.id, checkpointId), eq(courses.instructorId, instructorId)))
    .limit(1);
  if (rows.length === 0) throw new Error("checkpoint not found");
}

/**
 * Every locking mutator below opens with the same `SELECT ... FOR
 * UPDATE`, inside its own transaction, joined against `courses` so
 * `instructorId`'s ownership is established in the same query as the
 * checkpoint's existence -- one atomic step, not "does it exist" then
 * "do they own it", so a stranger gets the exact same "checkpoint not
 * found" whether the id is bogus or just belongs to someone else (R52 /
 * I5). Two mutators racing each other (e.g. a redraft and a publish)
 * serialise on this row lock instead of interleaving.
 *
 * Not extracted into a shared helper: the two Drizzle drivers this
 * project supports (postgres-js and PGlite, see src/db/client.ts) give
 * `tx` a different, mutually-incompatible transaction type in each
 * branch, and a generic wrapper over both isn't worth the type
 * gymnastics for an eight-line query used in three places. Each call
 * site repeats it verbatim instead.
 */

export async function createCourse(input: {
  instructorId: string;
  name: string;
  term: string;
  endsOn: Date | null;
}): Promise<string> {
  // Required, not optional: the retention sweep skips a course with no end
  // date, so a null here means this course's data is never purged.
  if (!input.endsOn) throw new Error("a course needs an end date");

  const [course] = await db.insert(courses).values({
    instructorId: input.instructorId,
    name: input.name,
    term: input.term,
    endsOn: input.endsOn,
  }).returning();

  await recordAudit({
    actorType: "instructor", actorId: input.instructorId,
    action: "course.created", subjectType: "course", subjectId: course.id,
  });

  return course.id;
}

export async function listCourses(instructorId: string) {
  return db
    .select({
      id: courses.id, name: courses.name, term: courses.term, endsOn: courses.endsOn,
    })
    .from(courses)
    .where(eq(courses.instructorId, instructorId));
}

export async function createCheckpoint(input: {
  instructorId: string;
  courseId: string;
  title: string;
  assignmentText: string;
  rubricText: string | null;
  objectives: string[];
}): Promise<string> {
  if (input.objectives.length < 1 || input.objectives.length > 3) {
    throw new Error("a checkpoint needs one to three objectives");
  }

  const course = await db.query.courses.findFirst({
    where: and(eq(courses.id, input.courseId), eq(courses.instructorId, input.instructorId)),
  });
  if (!course) throw new Error("course not found");

  const [checkpoint] = await db.insert(checkpoints).values({
    courseId: input.courseId,
    title: input.title,
    assignmentText: input.assignmentText,
    rubricText: input.rubricText,
    accessToken: randomBytes(16).toString("base64url"),
    consentVersion: CURRENT_CONSENT_VERSION,
  }).returning();

  await db.insert(objectives).values(
    input.objectives.map((text, index) => ({
      checkpointId: checkpoint.id, position: index + 1, text,
    })),
  );

  await recordAudit({
    actorType: "instructor", actorId: input.instructorId,
    action: "checkpoint.created", subjectType: "checkpoint", subjectId: checkpoint.id,
    metadata: { objectiveCount: input.objectives.length },
  });

  return checkpoint.id;
}

const KINDS = [
  { kind: "explain_reasoning", field: "explainReasoning" },
  { kind: "diagnose_error", field: "diagnoseError" },
  { kind: "apply_changed_scenario", field: "applyChangedScenario" },
] as const;

// I5: spec sec. 11 requires a rate limit on every model-triggering
// operation, not just authentication. Question drafting issues one
// billed model call per request with nothing else standing between a
// click (or a scripted loop of them) and the provider, so it gets its
// own window, keyed per instructor -- generous enough that no legitimate
// instructor iterating on a checkpoint's drafted questions ever notices
// it, tight enough that a runaway loop cannot turn into an unbounded
// bill.
export const DRAFT_QUESTIONS_THROTTLE_WINDOW_MS = 15 * 60 * 1000;
export const MAX_DRAFT_QUESTIONS_PER_WINDOW = 20;

/**
 * M6: this is the one exported mutator that used to have no internal
 * ownership check -- callers were trusted to call `assertOwnsCheckpoint`
 * first. `instructorId` is now a required parameter and the check lives
 * here, so a future caller cannot forget it.
 *
 * R52: wrapped in a transaction that locks the checkpoint row before
 * reading its status, so a concurrent `publishCheckpoint` cannot land
 * between this function's status read and its delete+insert of
 * questions -- the two transactions serialise on the row lock instead.
 * The model call sits inside the lock deliberately: the write below is
 * only correct relative to the status this function just read, and
 * holding the lock across the call is what keeps that true.
 *
 * I5: the throttle check runs before the transaction opens, using the
 * plain module-level `db` -- `checkAndRecordThrottleHit` must never run
 * from inside an already-open `db.transaction` (PGlite has a single
 * connection and would self-deadlock), so it cannot live inside the
 * `tx` callback below. It is also deliberately unconditional: a request
 * against an id that turns out not to exist, or a checkpoint that turns
 * out to already be published, still counts against the caller's
 * budget, the same way `requestMagicLink` charges the throttle before
 * it knows whether the request will actually send anything.
 */
export async function draftQuestionsFor(
  instructorId: string,
  checkpointId: string,
  provider: ModelProvider = getProvider(),
): Promise<void> {
  const hitCount = await checkAndRecordThrottleHit(
    `draft_questions:${instructorId}`, DRAFT_QUESTIONS_THROTTLE_WINDOW_MS,
  );
  if (hitCount > MAX_DRAFT_QUESTIONS_PER_WINDOW) {
    throw new Error("too many question-drafting requests -- try again shortly");
  }

  await db.transaction(async (tx) => {
    const locked = await tx
      .select({ checkpoint: checkpoints })
      .from(checkpoints)
      .innerJoin(courses, eq(checkpoints.courseId, courses.id))
      .where(and(eq(checkpoints.id, checkpointId), eq(courses.instructorId, instructorId)))
      .for("update", { of: checkpoints })
      .limit(1);
    if (locked.length === 0) throw new Error("checkpoint not found");
    const checkpoint = locked[0].checkpoint;
    if (checkpoint.status !== "draft") {
      throw new Error("cannot redraft a published checkpoint");
    }

    const objectiveRows = await tx.select().from(objectives)
      .where(eq(objectives.checkpointId, checkpointId));

    const call = await provider.draftQuestions({
      assignmentText: checkpoint.assignmentText,
      objectives: objectiveRows.map((o) => o.text),
      rubricText: checkpoint.rubricText,
    });

    await tx.delete(questions).where(eq(questions.checkpointId, checkpointId));
    await tx.insert(questions).values(
      KINDS.map((entry, index) => ({
        checkpointId,
        kind: entry.kind,
        position: index + 1,
        draftText: call.value[entry.field],
        text: call.value[entry.field],
        objectiveId: objectiveRows[Math.min(index, objectiveRows.length - 1)]?.id ?? null,
        provenance: "accepted_as_drafted" as const,
        approvedAt: null,
      })),
    );
  });
}

/**
 * C2 / I5 / R52: a single joined, locking lookup establishes existence,
 * ownership, and the checkpoint's current status all at once. A stranger
 * (wrong instructorId) and a bogus questionId both fail the same way --
 * "question not found" -- so there is no oracle for either the question's
 * or the checkpoint's existence. Once a checkpoint leaves `draft`, its
 * questions are answered evidence, not a form: editing or approving text
 * after publish would silently rewrite what respondents were shown while
 * leaving the analysis and audit trail looking like nothing happened, so
 * that path is refused outright rather than allowed and logged.
 */
export async function approveQuestion(input: {
  instructorId: string;
  questionId: string;
  finalText: string;
}): Promise<void> {
  const trimmed = input.finalText.trim();
  if (trimmed.length < 10) throw new Error("a question needs at least 10 characters");

  const provenance = await db.transaction(async (tx) => {
    const rows = await tx
      .select({ question: questions, checkpoint: checkpoints })
      .from(questions)
      .innerJoin(checkpoints, eq(questions.checkpointId, checkpoints.id))
      .innerJoin(courses, eq(checkpoints.courseId, courses.id))
      .where(and(eq(questions.id, input.questionId), eq(courses.instructorId, input.instructorId)))
      .for("update", { of: checkpoints })
      .limit(1);
    if (rows.length === 0) throw new Error("question not found");
    const { question, checkpoint } = rows[0];

    if (checkpoint.status !== "draft") {
      throw new Error("cannot edit a question after the checkpoint has been published");
    }

    const provenance =
      question.draftText === null ? "authored"
      : question.draftText.trim() === trimmed ? "accepted_as_drafted"
      : "edited";

    await tx.update(questions)
      .set({ text: trimmed, provenance, approvedAt: new Date() })
      .where(eq(questions.id, input.questionId));

    return provenance;
  });

  // Outside the transaction, on the plain (non-tx) `db`: PGlite's single
  // connection means a `db` call made *while* a `tx` is still open would
  // block waiting on the same connection the open transaction is holding
  // -- a self-deadlock. publishCheckpoint and closeCheckpoint follow the
  // same pattern for the same reason.
  await recordAudit({
    actorType: "instructor", actorId: input.instructorId,
    action: "question.approved", subjectType: "question", subjectId: input.questionId,
    metadata: { provenance },
  });
}

/**
 * I1 / R52: publishing is a one-way `draft -> published` transition,
 * locked the same way as the other mutators. A checkpoint that has
 * already been published or closed refuses a second publish -- without
 * this, re-publishing a closed checkpoint reopened response collection
 * after analysis had already run, leaving `closesAt` stamped in the
 * past for later tasks to reason about.
 */
export async function publishCheckpoint(
  instructorId: string,
  checkpointId: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    const locked = await tx
      .select({ checkpoint: checkpoints })
      .from(checkpoints)
      .innerJoin(courses, eq(checkpoints.courseId, courses.id))
      .where(and(eq(checkpoints.id, checkpointId), eq(courses.instructorId, instructorId)))
      .for("update", { of: checkpoints })
      .limit(1);
    if (locked.length === 0) throw new Error("checkpoint not found");
    const checkpoint = locked[0].checkpoint;
    if (checkpoint.status !== "draft") {
      throw new Error("only a draft checkpoint can be published");
    }

    const rows = await tx.select().from(questions).where(eq(questions.checkpointId, checkpointId));
    if (rows.length !== 3) throw new Error("a checkpoint needs exactly three questions");
    if (rows.some((q) => q.approvedAt === null)) {
      throw new Error("every question must be approved before publishing");
    }

    await tx.update(checkpoints)
      .set({ status: "published", opensAt: new Date() })
      .where(eq(checkpoints.id, checkpointId));
  });

  await recordAudit({
    actorType: "instructor", actorId: instructorId,
    action: "checkpoint.published", subjectType: "checkpoint", subjectId: checkpointId,
  });
}

/**
 * The idempotency key below is per question, so closing twice enqueues
 * nothing new.
 *
 * M4: `enqueue("analysis", ...)` here is the ONLY place anything ever
 * enqueues an analysis job, and this key is permanent (there is no
 * "unclose and reclose" path that would let it fire again) -- so once a
 * question's analysis job has run, nothing in the product ever re-runs
 * it. An earlier version of this comment described a review-screen
 * control that "triggers a fresh run by calling `runAnalysis` directly";
 * no such control exists anywhere in the product -- `runAnalysis`
 * (src/server/analysis.ts) is called only from the job handler
 * registered at the bottom of that file, and the only way to invoke it a
 * second time for the same question today is an operator running it
 * directly against the database (`docs/runbook.md`). See
 * `docs/pilot-readiness.md` for what this means for `src/server/review.ts`'s
 * carry-forward logic (`findCarryForwardOverride`, the
 * `status.carried_forward` review event, `carriedOverrideCount`): it is
 * unreachable in this version of the product, since nothing re-runs
 * analysis for a question that already has a run.
 *
 * R52: the status read-check-write is locked the same way as the other
 * mutators. The job-enqueue loop and audit record happen after the
 * transaction commits (as before) -- `enqueue`'s own idempotency key is
 * what keeps a second `closeCheckpoint` call from creating duplicate
 * jobs, so there is nothing left for the row lock to protect there.
 */
export async function closeCheckpoint(
  instructorId: string,
  checkpointId: string,
): Promise<void> {
  const transitioned = await db.transaction(async (tx) => {
    const locked = await tx
      .select({ checkpoint: checkpoints })
      .from(checkpoints)
      .innerJoin(courses, eq(checkpoints.courseId, courses.id))
      .where(and(eq(checkpoints.id, checkpointId), eq(courses.instructorId, instructorId)))
      .for("update", { of: checkpoints })
      .limit(1);
    if (locked.length === 0) throw new Error("checkpoint not found");
    const checkpoint = locked[0].checkpoint;
    if (checkpoint.status === "draft") {
      throw new Error("only a published checkpoint can be closed");
    }
    if (checkpoint.status === "closed") return false;

    await tx.update(checkpoints)
      .set({ status: "closed", closesAt: new Date() })
      .where(eq(checkpoints.id, checkpointId));
    return true;
  });

  if (!transitioned) return;

  const questionRows = await db.select().from(questions)
    .where(eq(questions.checkpointId, checkpointId));

  for (const question of questionRows) {
    // The idempotency key is what makes a double close safe.
    await enqueue("analysis", { questionId: question.id }, {
      idempotencyKey: `analysis:${question.id}`,
    });
  }

  await recordAudit({
    actorType: "instructor", actorId: instructorId,
    action: "checkpoint.closed", subjectType: "checkpoint", subjectId: checkpointId,
    metadata: { questionCount: questionRows.length },
  });
}
