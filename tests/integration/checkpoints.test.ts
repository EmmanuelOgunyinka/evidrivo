import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { checkpoints, courses, instructors, objectives, questions } from "@/db/schema";
import {
  approveQuestion, assertOwnsCheckpoint, createCheckpoint,
  draftQuestionsFor, publishCheckpoint,
  MAX_DRAFT_QUESTIONS_PER_WINDOW,
} from "@/server/checkpoints";
import { FakeModelProvider } from "@/providers/fake";

async function makeInstructorWithCourse(email: string) {
  const [instructor] = await db.insert(instructors).values({ email }).returning();
  const [course] = await db.insert(courses)
    .values({ instructorId: instructor.id, name: "STAT 101", term: "Fall 2026" }).returning();
  return { instructor, course };
}

beforeEach(async () => { await db.delete(instructors); });

describe("checkpoint authoring", () => {
  it("creates a draft checkpoint with objectives and a unique access token", async () => {
    const { instructor, course } = await makeInstructorWithCourse("a@example.edu");
    const id = await createCheckpoint({
      instructorId: instructor.id, courseId: course.id,
      title: "Sampling distributions",
      assignmentText: "Describe the sampling distribution of the mean.",
      rubricText: null,
      objectives: ["Interpret a p-value conditionally.", "Relate sample size to spread."],
    });

    const checkpoint = await db.query.checkpoints.findFirst({ where: eq(checkpoints.id, id) });
    expect(checkpoint?.status).toBe("draft");
    expect(checkpoint?.accessToken).toMatch(/^[A-Za-z0-9_-]{16,}$/);
    expect(await db.select().from(objectives).where(eq(objectives.checkpointId, id))).toHaveLength(2);
  });

  it("rejects more than three objectives", async () => {
    const { instructor, course } = await makeInstructorWithCourse("a@example.edu");
    await expect(createCheckpoint({
      instructorId: instructor.id, courseId: course.id, title: "t",
      assignmentText: "a", rubricText: null,
      objectives: ["one", "two", "three", "four"],
    })).rejects.toThrow(/one to three objectives/i);
  });

  it("drafts exactly three questions, all unapproved", async () => {
    const { instructor, course } = await makeInstructorWithCourse("a@example.edu");
    const id = await createCheckpoint({
      instructorId: instructor.id, courseId: course.id, title: "t",
      assignmentText: "a", rubricText: null, objectives: ["o1"],
    });

    await draftQuestionsFor(instructor.id, id, new FakeModelProvider());
    const rows = await db.select().from(questions).where(eq(questions.checkpointId, id));
    expect(rows).toHaveLength(3);
    expect(rows.map((r) => r.kind).sort())
      .toEqual(["apply_changed_scenario", "diagnose_error", "explain_reasoning"]);
    expect(rows.every((r) => r.approvedAt === null)).toBe(true);
    expect(rows.every((r) => r.draftText !== null)).toBe(true);
  });

  it("records provenance as accepted_as_drafted when the text is unchanged", async () => {
    const { instructor, course } = await makeInstructorWithCourse("a@example.edu");
    const id = await createCheckpoint({
      instructorId: instructor.id, courseId: course.id, title: "t",
      assignmentText: "a", rubricText: null, objectives: ["o1"],
    });
    await draftQuestionsFor(instructor.id, id, new FakeModelProvider());
    const [q] = await db.select().from(questions).where(eq(questions.checkpointId, id));

    await approveQuestion({ instructorId: instructor.id, questionId: q.id, finalText: q.draftText! });
    const after = await db.query.questions.findFirst({ where: eq(questions.id, q.id) });
    expect(after?.provenance).toBe("accepted_as_drafted");
    expect(after?.approvedAt).not.toBeNull();
  });

  it("records provenance as edited when the instructor changes the text", async () => {
    const { instructor, course } = await makeInstructorWithCourse("a@example.edu");
    const id = await createCheckpoint({
      instructorId: instructor.id, courseId: course.id, title: "t",
      assignmentText: "a", rubricText: null, objectives: ["o1"],
    });
    await draftQuestionsFor(instructor.id, id, new FakeModelProvider());
    const [q] = await db.select().from(questions).where(eq(questions.checkpointId, id));

    await approveQuestion({
      instructorId: instructor.id, questionId: q.id,
      finalText: "A rewritten question that the instructor wrote instead.",
    });
    const after = await db.query.questions.findFirst({ where: eq(questions.id, q.id) });
    expect(after?.provenance).toBe("edited");
    expect(after?.text).toContain("rewritten");
  });

  it("REFUSES to publish while any question is unapproved", async () => {
    const { instructor, course } = await makeInstructorWithCourse("a@example.edu");
    const id = await createCheckpoint({
      instructorId: instructor.id, courseId: course.id, title: "t",
      assignmentText: "a", rubricText: null, objectives: ["o1"],
    });
    await draftQuestionsFor(instructor.id, id, new FakeModelProvider());

    await expect(publishCheckpoint(instructor.id, id))
      .rejects.toThrow(/every question must be approved/i);

    const checkpoint = await db.query.checkpoints.findFirst({ where: eq(checkpoints.id, id) });
    expect(checkpoint?.status).toBe("draft");
  });

  it("publishes once all three questions are approved", async () => {
    const { instructor, course } = await makeInstructorWithCourse("a@example.edu");
    const id = await createCheckpoint({
      instructorId: instructor.id, courseId: course.id, title: "t",
      assignmentText: "a", rubricText: null, objectives: ["o1"],
    });
    await draftQuestionsFor(instructor.id, id, new FakeModelProvider());
    for (const q of await db.select().from(questions).where(eq(questions.checkpointId, id))) {
      await approveQuestion({ instructorId: instructor.id, questionId: q.id, finalText: q.draftText! });
    }

    await publishCheckpoint(instructor.id, id);
    const checkpoint = await db.query.checkpoints.findFirst({ where: eq(checkpoints.id, id) });
    expect(checkpoint?.status).toBe("published");
  });

  it("refuses cross-instructor access to a checkpoint", async () => {
    const owner = await makeInstructorWithCourse("owner@example.edu");
    const stranger = await makeInstructorWithCourse("stranger@example.edu");
    const id = await createCheckpoint({
      instructorId: owner.instructor.id, courseId: owner.course.id, title: "t",
      assignmentText: "a", rubricText: null, objectives: ["o1"],
    });

    await expect(assertOwnsCheckpoint(stranger.instructor.id, id)).rejects.toThrow(/not found/i);
    await expect(assertOwnsCheckpoint(owner.instructor.id, id)).resolves.toBeUndefined();
  });

  // C2: a published checkpoint's questions are answered evidence, not a
  // form -- rewriting them after students have responded would silently
  // invalidate the stored clusters and every response while leaving the
  // audit trail (a fresh approvedAt) looking like nothing happened.
  it("refuses to approve a question once the checkpoint has been published", async () => {
    const { instructor, course } = await makeInstructorWithCourse("a@example.edu");
    const id = await createCheckpoint({
      instructorId: instructor.id, courseId: course.id, title: "t",
      assignmentText: "a", rubricText: null, objectives: ["o1"],
    });
    await draftQuestionsFor(instructor.id, id, new FakeModelProvider());
    const rows = await db.select().from(questions).where(eq(questions.checkpointId, id));
    for (const q of rows) {
      await approveQuestion({ instructorId: instructor.id, questionId: q.id, finalText: q.draftText! });
    }
    await publishCheckpoint(instructor.id, id);

    await expect(approveQuestion({
      instructorId: instructor.id, questionId: rows[0].id,
      finalText: "A brand new question text after publish.",
    })).rejects.toThrow(/checkpoint has been published/i);

    // The text on record is unchanged -- the rejected edit never landed.
    const after = await db.query.questions.findFirst({ where: eq(questions.id, rows[0].id) });
    expect(after?.text).toBe(rows[0].draftText);
  });

  // M6: draftQuestionsFor used to have no ownership check of its own --
  // it trusted every caller to have checked first.
  it("refuses to draft questions for a checkpoint the caller does not own", async () => {
    const owner = await makeInstructorWithCourse("owner2@example.edu");
    const stranger = await makeInstructorWithCourse("stranger2@example.edu");
    const id = await createCheckpoint({
      instructorId: owner.instructor.id, courseId: owner.course.id, title: "t",
      assignmentText: "a", rubricText: null, objectives: ["o1"],
    });

    await expect(draftQuestionsFor(stranger.instructor.id, id, new FakeModelProvider()))
      .rejects.toThrow(/not found/i);
    expect(await db.select().from(questions).where(eq(questions.checkpointId, id))).toHaveLength(0);
  });

  // I5: a bogus question id and a real question id owned by someone else
  // must be indistinguishable from the error message alone, or the
  // message itself becomes an oracle for whether the id exists.
  it("gives the same 'not found' message for a bogus question id and someone else's question", async () => {
    const owner = await makeInstructorWithCourse("owner3@example.edu");
    const stranger = await makeInstructorWithCourse("stranger3@example.edu");
    const id = await createCheckpoint({
      instructorId: owner.instructor.id, courseId: owner.course.id, title: "t",
      assignmentText: "a", rubricText: null, objectives: ["o1"],
    });
    await draftQuestionsFor(owner.instructor.id, id, new FakeModelProvider());
    const [realQuestion] = await db.select().from(questions).where(eq(questions.checkpointId, id));

    let bogusMessage = "";
    let strangerMessage = "";
    try {
      await approveQuestion({
        instructorId: stranger.instructor.id, questionId: "00000000-0000-0000-0000-000000000000",
        finalText: "Ten characters at least.",
      });
    } catch (error) {
      bogusMessage = error instanceof Error ? error.message : String(error);
    }
    try {
      await approveQuestion({
        instructorId: stranger.instructor.id, questionId: realQuestion.id,
        finalText: "Ten characters at least.",
      });
    } catch (error) {
      strangerMessage = error instanceof Error ? error.message : String(error);
    }

    expect(bogusMessage).toMatch(/not found/i);
    expect(strangerMessage).toBe(bogusMessage);
  });

  // I5: spec sec. 11 requires a rate limit on model-triggering operations
  // too, not just authentication -- draftQuestionsFor used to issue one
  // billed model call per invocation with nothing standing between it and
  // the provider. Reuses the exact same atomic counter mechanism as the
  // auth throttle (src/server/auth.ts's checkAndRecordThrottleHit), keyed
  // per instructor so one instructor's redrafting never affects another's
  // budget.
  it("I5: throttles draftQuestionsFor per instructor within a rolling window", async () => {
    const { instructor, course } = await makeInstructorWithCourse("throttle@example.edu");
    const id = await createCheckpoint({
      instructorId: instructor.id, courseId: course.id, title: "t",
      assignmentText: "a", rubricText: null, objectives: ["o1"],
    });

    for (let i = 0; i < MAX_DRAFT_QUESTIONS_PER_WINDOW; i += 1) {
      await draftQuestionsFor(instructor.id, id, new FakeModelProvider());
    }

    await expect(draftQuestionsFor(instructor.id, id, new FakeModelProvider()))
      .rejects.toThrow(/too many/i);

    // A different instructor's own budget is untouched.
    const other = await makeInstructorWithCourse("throttle-other@example.edu");
    const otherId = await createCheckpoint({
      instructorId: other.instructor.id, courseId: other.course.id, title: "t",
      assignmentText: "a", rubricText: null, objectives: ["o1"],
    });
    await expect(draftQuestionsFor(other.instructor.id, otherId, new FakeModelProvider()))
      .resolves.toBeUndefined();
  });
});

import { closeCheckpoint, createCourse, listCourses } from "@/server/checkpoints";
import { jobs } from "@/db/schema";

describe("courses and closing", () => {
  it("creates a course and lists only that instructor's courses", async () => {
    const [mine] = await db.insert(instructors).values({ email: "mine@example.edu" }).returning();
    const [theirs] = await db.insert(instructors).values({ email: "theirs@example.edu" }).returning();

    await createCourse({
      instructorId: mine.id, name: "STAT 101", term: "Fall 2026",
      endsOn: new Date("2026-12-18"),
    });
    await createCourse({
      instructorId: theirs.id, name: "STAT 200", term: "Fall 2026",
      endsOn: new Date("2026-12-18"),
    });

    const listed = await listCourses(mine.id);
    expect(listed).toHaveLength(1);
    expect(listed[0].name).toBe("STAT 101");
  });

  it("requires an end date, because the retention sweep depends on it", async () => {
    const [instructor] = await db.insert(instructors).values({ email: "a@example.edu" }).returning();
    await expect(createCourse({
      instructorId: instructor.id, name: "STAT 101", term: "Fall 2026", endsOn: null,
    })).rejects.toThrow(/end date/i);
  });

  it("closing a published checkpoint enqueues one analysis job per question", async () => {
    await db.delete(jobs);
    const { instructor, course } = await makeInstructorWithCourse("a@example.edu");
    const id = await createCheckpoint({
      instructorId: instructor.id, courseId: course.id, title: "t",
      assignmentText: "a", rubricText: null, objectives: ["o1"],
    });
    await draftQuestionsFor(instructor.id, id, new FakeModelProvider());
    for (const q of await db.select().from(questions).where(eq(questions.checkpointId, id))) {
      await approveQuestion({ instructorId: instructor.id, questionId: q.id, finalText: q.draftText! });
    }
    await publishCheckpoint(instructor.id, id);

    await closeCheckpoint(instructor.id, id);

    const checkpoint = await db.query.checkpoints.findFirst({ where: eq(checkpoints.id, id) });
    expect(checkpoint?.status).toBe("closed");
    expect(checkpoint?.closesAt).not.toBeNull();
    expect(await db.select().from(jobs).where(eq(jobs.kind, "analysis"))).toHaveLength(3);
  });

  it("closing twice does not enqueue a second set of analysis jobs", async () => {
    await db.delete(jobs);
    const { instructor, course } = await makeInstructorWithCourse("a@example.edu");
    const id = await createCheckpoint({
      instructorId: instructor.id, courseId: course.id, title: "t",
      assignmentText: "a", rubricText: null, objectives: ["o1"],
    });
    await draftQuestionsFor(instructor.id, id, new FakeModelProvider());
    for (const q of await db.select().from(questions).where(eq(questions.checkpointId, id))) {
      await approveQuestion({ instructorId: instructor.id, questionId: q.id, finalText: q.draftText! });
    }
    await publishCheckpoint(instructor.id, id);

    await closeCheckpoint(instructor.id, id);
    await closeCheckpoint(instructor.id, id);
    expect(await db.select().from(jobs).where(eq(jobs.kind, "analysis"))).toHaveLength(3);
  });

  it("refuses to close a checkpoint that was never published", async () => {
    const { instructor, course } = await makeInstructorWithCourse("a@example.edu");
    const id = await createCheckpoint({
      instructorId: instructor.id, courseId: course.id, title: "t",
      assignmentText: "a", rubricText: null, objectives: ["o1"],
    });
    await expect(closeCheckpoint(instructor.id, id)).rejects.toThrow(/published/i);
  });

  // I1: re-publishing a closed checkpoint reopened response collection
  // after analysis had already run, leaving closesAt stamped in the past
  // -- a contradictory row later tasks would have to reason about.
  it("refuses to publish an already-published checkpoint", async () => {
    const { instructor, course } = await makeInstructorWithCourse("a@example.edu");
    const id = await createCheckpoint({
      instructorId: instructor.id, courseId: course.id, title: "t",
      assignmentText: "a", rubricText: null, objectives: ["o1"],
    });
    await draftQuestionsFor(instructor.id, id, new FakeModelProvider());
    for (const q of await db.select().from(questions).where(eq(questions.checkpointId, id))) {
      await approveQuestion({ instructorId: instructor.id, questionId: q.id, finalText: q.draftText! });
    }
    await publishCheckpoint(instructor.id, id);

    await expect(publishCheckpoint(instructor.id, id)).rejects.toThrow(/draft checkpoint/i);
  });

  it("refuses to publish a closed checkpoint", async () => {
    await db.delete(jobs);
    const { instructor, course } = await makeInstructorWithCourse("a@example.edu");
    const id = await createCheckpoint({
      instructorId: instructor.id, courseId: course.id, title: "t",
      assignmentText: "a", rubricText: null, objectives: ["o1"],
    });
    await draftQuestionsFor(instructor.id, id, new FakeModelProvider());
    for (const q of await db.select().from(questions).where(eq(questions.checkpointId, id))) {
      await approveQuestion({ instructorId: instructor.id, questionId: q.id, finalText: q.draftText! });
    }
    await publishCheckpoint(instructor.id, id);
    await closeCheckpoint(instructor.id, id);
    const before = await db.query.checkpoints.findFirst({ where: eq(checkpoints.id, id) });

    await expect(publishCheckpoint(instructor.id, id)).rejects.toThrow(/draft checkpoint/i);

    const after = await db.query.checkpoints.findFirst({ where: eq(checkpoints.id, id) });
    expect(after?.status).toBe("closed");
    expect(after?.closesAt?.getTime()).toBe(before?.closesAt?.getTime());
  });
});
