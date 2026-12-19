import { describe, it, expect, beforeAll } from "vitest";
import { db } from "@/db/client";
import { instructors, courses, checkpoints, participants } from "@/db/schema";

/**
 * Covers M10: `participants.label` is the identity-leak surface. Nothing
 * in application code stops a future roster-import feature writing a
 * real name, so the shape (`P-<digits>`) must be enforced by a database
 * CHECK constraint, not just a comment.
 */
describe("participants.label shape", () => {
  beforeAll(async () => {
    await db.delete(checkpoints);
    await db.delete(courses);
    await db.delete(instructors);
  });

  it("rejects a human name and accepts a generated pseudonym", async () => {
    const [instructor] = await db
      .insert(instructors)
      .values({ email: "label@example.edu" })
      .returning();
    const [course] = await db
      .insert(courses)
      .values({ instructorId: instructor.id, name: "STAT 101", term: "Fall 2026" })
      .returning();
    const [checkpoint] = await db
      .insert(checkpoints)
      .values({
        courseId: course.id,
        title: "Sampling distributions",
        assignmentText: "Describe the sampling distribution of the mean.",
        accessToken: "tok_label_1",
      })
      .returning();

    await expect(
      db.insert(participants).values({
        checkpointId: checkpoint.id,
        label: "Jane Doe",
        linkTokenHash: "hash_label_1",
      }),
    ).rejects.toThrow();

    const [valid] = await db
      .insert(participants)
      .values({
        checkpointId: checkpoint.id,
        label: "P-001",
        linkTokenHash: "hash_label_2",
      })
      .returning();
    expect(valid.label).toBe("P-001");
  });
});
