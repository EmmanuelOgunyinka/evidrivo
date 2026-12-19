import { randomBytes } from "node:crypto";
import { db } from "@/db/client";
import {
  auditEvents, checkpoints, courses, instructors, objectives, participants, questions, responses,
} from "@/db/schema";

export interface SeedOptions {
  /** Defaults to three responses covering correct, incorrect, and vague reasoning. */
  responseTexts?: string[];
}

export interface SeedResult {
  instructorId: string;
  courseId: string;
  checkpointId: string;
  objective: typeof objectives.$inferSelect;
  question: typeof questions.$inferSelect;
  participants: (typeof participants.$inferSelect)[];
  responses: (typeof responses.$inferSelect)[];
}

/**
 * `audit_events` deliberately carries no foreign key to `instructors` (see
 * schema.ts), so `db.delete(instructors)` -- the truncation every consumer
 * of this seed helper uses between tests -- never cascades into it. A test
 * that asserts an audit row exists (or that one survives a purge) could
 * pass on a leftover row from an earlier test in the same file instead of
 * the row its own assertion produced. Consumers of `seedSubmittedCheckpoint`
 * should clear with this helper instead of deleting `instructors` directly.
 */
export async function clearSeeded(): Promise<void> {
  await db.delete(instructors);
  await db.delete(auditEvents);
}

const DEFAULT_TEXTS = [
  "It is the chance the null hypothesis is true.",
  "It is how likely this data is, assuming the null hypothesis is correct.",
  "It tells you if the result is significant.",
];

/**
 * Seeds one instructor, course, published checkpoint, one objective, one
 * approved question, and one submitted response per participant.
 *
 * Every string here is synthetic. Real student responses must never become
 * repository fixtures.
 */
export async function seedSubmittedCheckpoint(
  options: SeedOptions = {},
): Promise<SeedResult> {
  const texts = options.responseTexts ?? DEFAULT_TEXTS;
  const suffix = randomBytes(6).toString("hex");

  const [instructor] = await db.insert(instructors)
    .values({ email: `faculty-${suffix}@example.edu` }).returning();

  const [course] = await db.insert(courses).values({
    instructorId: instructor.id,
    name: "STAT 101",
    term: "Fall 2026",
    endsOn: new Date("2026-12-18"),
  }).returning();

  const [checkpoint] = await db.insert(checkpoints).values({
    courseId: course.id,
    title: "Sampling distributions",
    assignmentText: "Describe the sampling distribution of the mean.",
    status: "published",
    accessToken: `tok_${suffix}`,
  }).returning();

  const [objective] = await db.insert(objectives).values({
    checkpointId: checkpoint.id,
    position: 1,
    text: "Interpret a p-value conditionally.",
  }).returning();

  const [question] = await db.insert(questions).values({
    checkpointId: checkpoint.id,
    kind: "explain_reasoning",
    position: 1,
    draftText: "What does the p-value tell you?",
    text: "What does the p-value tell you?",
    objectiveId: objective.id,
    provenance: "accepted_as_drafted",
    approvedAt: new Date(),
  }).returning();

  const people: (typeof participants.$inferSelect)[] = [];
  const answers: (typeof responses.$inferSelect)[] = [];

  for (const [index, text] of texts.entries()) {
    const [person] = await db.insert(participants).values({
      checkpointId: checkpoint.id,
      label: `P-${String(index + 1).padStart(3, "0")}`,
      linkTokenHash: `hash_${suffix}_${index}`,
      linkConsumedAt: new Date(),
      submittedAt: new Date(),
    }).returning();

    const [answer] = await db.insert(responses)
      .values({ participantId: person.id, questionId: question.id, text })
      .returning();

    people.push(person);
    answers.push(answer);
  }

  return {
    instructorId: instructor.id,
    courseId: course.id,
    checkpointId: checkpoint.id,
    objective,
    question,
    participants: people,
    responses: answers,
  };
}
