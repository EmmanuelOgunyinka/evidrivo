import { describe, it, expect, beforeEach } from "vitest";
import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import {
  consentEvents, courses, instructors,
  participants, questions, responses,
} from "@/db/schema";
import {
  createCheckpoint, approveQuestion, closeCheckpoint, draftQuestionsFor, publishCheckpoint,
} from "@/server/checkpoints";
import {
  generateParticipantLinks, openParticipantLink, recordConsent, submitResponses,
} from "@/server/participants";
import { FakeModelProvider } from "@/providers/fake";

async function publishedCheckpoint(email = "a@example.edu") {
  const [instructor] = await db.insert(instructors).values({ email }).returning();
  const [course] = await db.insert(courses)
    .values({ instructorId: instructor.id, name: "STAT 101", term: "Fall 2026" }).returning();
  const id = await createCheckpoint({
    instructorId: instructor.id, courseId: course.id, title: "t",
    assignmentText: "a", rubricText: null, objectives: ["o1"],
  });
  await draftQuestionsFor(instructor.id, id, new FakeModelProvider());
  for (const q of await db.select().from(questions).where(eq(questions.checkpointId, id))) {
    await approveQuestion({ instructorId: instructor.id, questionId: q.id, finalText: q.draftText! });
  }
  await publishCheckpoint(instructor.id, id);
  return { instructorId: instructor.id, checkpointId: id };
}

function tokenOf(url: string): string {
  return url.split("/c/")[1];
}

beforeEach(async () => { await db.delete(instructors); });

describe("participant links", () => {
  it("generates pseudonymous labels and stores only a hash of each token", async () => {
    const { instructorId, checkpointId } = await publishedCheckpoint();
    const links = await generateParticipantLinks(instructorId, checkpointId, 3);

    expect(links.map((l) => l.label)).toEqual(["P-001", "P-002", "P-003"]);
    const rows = await db.select().from(participants).where(eq(participants.checkpointId, checkpointId));
    for (const link of links) {
      expect(rows.some((r) => r.linkTokenHash === tokenOf(link.url))).toBe(false);
    }
  });

  it("never stores a student name anywhere", async () => {
    const { instructorId, checkpointId } = await publishedCheckpoint();
    await generateParticipantLinks(instructorId, checkpointId, 1);
    const [row] = await db.select().from(participants).where(eq(participants.checkpointId, checkpointId));
    expect(Object.keys(row)).not.toContain("name");
    expect(Object.keys(row)).not.toContain("email");
    expect(row.label).toBe("P-001");
  });

  it("opens a valid link and returns the three questions", async () => {
    const { instructorId, checkpointId } = await publishedCheckpoint();
    const [link] = await generateParticipantLinks(instructorId, checkpointId, 1);
    const opened = await openParticipantLink(tokenOf(link.url));
    expect(opened).not.toBeNull();
    expect(opened!.questions).toHaveLength(3);
  });

  it("records instructional and research consent separately", async () => {
    const { instructorId, checkpointId } = await publishedCheckpoint();
    const [link] = await generateParticipantLinks(instructorId, checkpointId, 1);

    expect(await recordConsent(tokenOf(link.url), { instructional: true, research: false })).toBe("ok");
    const [event] = await db.select().from(consentEvents);
    expect(event.instructionalConsent).toBe(true);
    expect(event.researchConsent).toBe(false);
    expect(event.declined).toBe(false);
    expect(event.consentVersion).toBe("v2");
  });

  it("treats a refused instructional consent as a decline and stores no responses", async () => {
    const { instructorId, checkpointId } = await publishedCheckpoint();
    const [link] = await generateParticipantLinks(instructorId, checkpointId, 1);

    expect(await recordConsent(tokenOf(link.url), { instructional: false, research: false })).toBe("declined");
    const [event] = await db.select().from(consentEvents);
    expect(event.declined).toBe(true);
    expect(await db.select().from(responses)).toHaveLength(0);
  });

  it("stores three responses, a completion code, and invalidates the link", async () => {
    const { instructorId, checkpointId } = await publishedCheckpoint();
    const [link] = await generateParticipantLinks(instructorId, checkpointId, 1);
    const token = tokenOf(link.url);
    await recordConsent(token, { instructional: true, research: true });

    const opened = await openParticipantLink(token);
    const result = await submitResponses(
      token,
      opened!.questions.map((q) => ({ questionId: q.id, text: `Answer to ${q.kind}` })),
    );

    expect(result?.completionCode).toMatch(/^[A-Z0-9]{6}$/);
    expect(await db.select().from(responses)).toHaveLength(3);
    expect(await openParticipantLink(token)).toBeNull();
  });

  it("is idempotent: a retried submit does not create a second set of responses", async () => {
    const { instructorId, checkpointId } = await publishedCheckpoint();
    const [link] = await generateParticipantLinks(instructorId, checkpointId, 1);
    const token = tokenOf(link.url);
    await recordConsent(token, { instructional: true, research: true });
    const opened = await openParticipantLink(token);
    const answers = opened!.questions.map((q) => ({ questionId: q.id, text: "a" }));

    await submitResponses(token, answers);
    const second = await submitResponses(token, answers);
    expect(second).toBeNull();
    expect(await db.select().from(responses)).toHaveLength(3);
  });

  it("refuses to submit without instructional consent", async () => {
    const { instructorId, checkpointId } = await publishedCheckpoint();
    const [link] = await generateParticipantLinks(instructorId, checkpointId, 1);
    const token = tokenOf(link.url);
    const opened = await openParticipantLink(token);

    await expect(
      submitResponses(token, opened!.questions.map((q) => ({ questionId: q.id, text: "a" }))),
    ).rejects.toThrow(/consent/i);
  });

  it("refuses an unknown token without revealing whether it ever existed", async () => {
    expect(await openParticipantLink("nope")).toBeNull();
    expect(await recordConsent("nope", { instructional: true, research: true })).toBe("invalid");
  });

  it("refuses links for a checkpoint that is not published", async () => {
    const [instructor] = await db.insert(instructors).values({ email: "b@example.edu" }).returning();
    const [course] = await db.insert(courses)
      .values({ instructorId: instructor.id, name: "c", term: "t" }).returning();
    const id = await createCheckpoint({
      instructorId: instructor.id, courseId: course.id, title: "t",
      assignmentText: "a", rubricText: null, objectives: ["o1"],
    });
    await expect(generateParticipantLinks(instructor.id, id, 1))
      .rejects.toThrow(/published/i);
  });

  // --- F1: submitResponses must not trust the client-controlled `answers`
  // array. Every scenario below asserts both the rejection AND that
  // nothing was written and the link stays usable.

  it("F1: refuses a question id from a different checkpoint, writes no row, and leaves the link unconsumed", async () => {
    const a = await publishedCheckpoint("a@example.edu");
    const b = await publishedCheckpoint("b@example.edu");
    const [linkA] = await generateParticipantLinks(a.instructorId, a.checkpointId, 1);
    const [linkB] = await generateParticipantLinks(b.instructorId, b.checkpointId, 1);
    const tokenA = tokenOf(linkA.url);

    await recordConsent(tokenA, { instructional: true, research: true });
    const openedA = await openParticipantLink(tokenA);
    const openedB = await openParticipantLink(tokenOf(linkB.url));
    const foreignQuestionId = openedB!.questions[0].id;

    const foreignAnswers = [
      { questionId: foreignQuestionId, text: "a smuggled answer" },
      ...openedA!.questions.slice(1).map((q) => ({ questionId: q.id, text: "a" })),
    ];

    await expect(submitResponses(tokenA, foreignAnswers)).rejects.toThrow(/own questions/i);

    expect(await db.select().from(responses)).toHaveLength(0);
    expect(await openParticipantLink(tokenA)).not.toBeNull();
  });

  it("F1: refuses an empty answers array, writes no row, and leaves the link unconsumed", async () => {
    const { instructorId, checkpointId } = await publishedCheckpoint();
    const [link] = await generateParticipantLinks(instructorId, checkpointId, 1);
    const token = tokenOf(link.url);
    await recordConsent(token, { instructional: true, research: true });

    await expect(submitResponses(token, [])).rejects.toThrow(/own questions/i);

    expect(await db.select().from(responses)).toHaveLength(0);
    expect(await openParticipantLink(token)).not.toBeNull();
  });

  it("F1: refuses a partial submission missing one of the checkpoint's questions", async () => {
    const { instructorId, checkpointId } = await publishedCheckpoint();
    const [link] = await generateParticipantLinks(instructorId, checkpointId, 1);
    const token = tokenOf(link.url);
    await recordConsent(token, { instructional: true, research: true });
    const opened = await openParticipantLink(token);

    await expect(
      submitResponses(token, opened!.questions.slice(0, 2).map((q) => ({ questionId: q.id, text: "a" }))),
    ).rejects.toThrow(/own questions/i);

    expect(await db.select().from(responses)).toHaveLength(0);
    expect(await openParticipantLink(token)).not.toBeNull();
  });

  it("F1: refuses a duplicate question id in the submission", async () => {
    const { instructorId, checkpointId } = await publishedCheckpoint();
    const [link] = await generateParticipantLinks(instructorId, checkpointId, 1);
    const token = tokenOf(link.url);
    await recordConsent(token, { instructional: true, research: true });
    const opened = await openParticipantLink(token);
    const [q0, q1] = opened!.questions;

    await expect(
      submitResponses(token, [
        { questionId: q0.id, text: "a" },
        { questionId: q0.id, text: "b" },
        { questionId: q1.id, text: "c" },
      ]),
    ).rejects.toThrow(/own questions/i);

    expect(await db.select().from(responses)).toHaveLength(0);
    expect(await openParticipantLink(token)).not.toBeNull();
  });

  it("F1: refuses empty or whitespace-only answer text", async () => {
    const { instructorId, checkpointId } = await publishedCheckpoint();
    const [link] = await generateParticipantLinks(instructorId, checkpointId, 1);
    const token = tokenOf(link.url);
    await recordConsent(token, { instructional: true, research: true });
    const opened = await openParticipantLink(token);

    const answers = opened!.questions.map((q, i) => ({ questionId: q.id, text: i === 0 ? "   " : "a" }));
    await expect(submitResponses(token, answers)).rejects.toThrow(/cannot be empty/i);

    expect(await db.select().from(responses)).toHaveLength(0);
    expect(await openParticipantLink(token)).not.toBeNull();
  });

  it("F1: refuses answer text longer than the maximum length", async () => {
    const { instructorId, checkpointId } = await publishedCheckpoint();
    const [link] = await generateParticipantLinks(instructorId, checkpointId, 1);
    const token = tokenOf(link.url);
    await recordConsent(token, { instructional: true, research: true });
    const opened = await openParticipantLink(token);

    const tooLong = "x".repeat(4001);
    const answers = opened!.questions.map((q, i) => ({ questionId: q.id, text: i === 0 ? tooLong : "a" }));
    await expect(submitResponses(token, answers)).rejects.toThrow(/longer than/i);

    expect(await db.select().from(responses)).toHaveLength(0);
    expect(await openParticipantLink(token)).not.toBeNull();
  });

  // --- F2: write paths must respect checkpoint status and link state, and
  // consent must never reveal *why* a link is invalid.

  it("F2: recordConsent returns the same invalid outcome for an unknown, a consumed, and a closed link", async () => {
    const { instructorId, checkpointId } = await publishedCheckpoint();
    const [consumedLink] = await generateParticipantLinks(instructorId, checkpointId, 1);
    const [closedLink] = await generateParticipantLinks(instructorId, checkpointId, 1);
    const consumedToken = tokenOf(consumedLink.url);
    const closedToken = tokenOf(closedLink.url);

    await recordConsent(consumedToken, { instructional: true, research: true });
    const opened = await openParticipantLink(consumedToken);
    await submitResponses(consumedToken, opened!.questions.map((q) => ({ questionId: q.id, text: "a" })));

    await closeCheckpoint(instructorId, checkpointId);

    expect(await recordConsent("nope", { instructional: true, research: true })).toBe("invalid");
    expect(await recordConsent(consumedToken, { instructional: true, research: true })).toBe("invalid");
    expect(await recordConsent(closedToken, { instructional: true, research: true })).toBe("invalid");
  });

  it("F2: refuses to write responses into a checkpoint that has since been closed", async () => {
    const { instructorId, checkpointId } = await publishedCheckpoint();
    const [link] = await generateParticipantLinks(instructorId, checkpointId, 1);
    const token = tokenOf(link.url);
    await recordConsent(token, { instructional: true, research: true });
    const opened = await openParticipantLink(token);
    const answers = opened!.questions.map((q) => ({ questionId: q.id, text: "a" }));

    await closeCheckpoint(instructorId, checkpointId);

    expect(await submitResponses(token, answers)).toBeNull();
    expect(await db.select().from(responses)).toHaveLength(0);
  });

  // --- F3: consent decisions are latest-wins.

  it("F3: a decline recorded after an earlier consent is the decision that counts", async () => {
    const { instructorId, checkpointId } = await publishedCheckpoint();
    const [link] = await generateParticipantLinks(instructorId, checkpointId, 1);
    const token = tokenOf(link.url);

    expect(await recordConsent(token, { instructional: true, research: true })).toBe("ok");
    expect(await recordConsent(token, { instructional: false, research: false })).toBe("declined");

    const opened = await openParticipantLink(token);
    await expect(
      submitResponses(token, opened!.questions.map((q) => ({ questionId: q.id, text: "a" }))),
    ).rejects.toThrow(/consent/i);
    expect(await db.select().from(responses)).toHaveLength(0);
  });

  // --- F4: label allocation must survive a delete-then-regenerate.

  it("F4: allocates the next label from the highest existing one, not a row count, after a delete", async () => {
    const { instructorId, checkpointId } = await publishedCheckpoint();
    await generateParticipantLinks(instructorId, checkpointId, 3);

    await db.delete(participants).where(
      and(eq(participants.checkpointId, checkpointId), eq(participants.label, "P-001")),
    );

    const [next] = await generateParticipantLinks(instructorId, checkpointId, 1);
    expect(next.label).toBe("P-004");

    const rows = await db.select({ label: participants.label }).from(participants)
      .where(eq(participants.checkpointId, checkpointId));
    expect(rows.map((r) => r.label).sort()).toEqual(["P-002", "P-003", "P-004"]);
  });
});
