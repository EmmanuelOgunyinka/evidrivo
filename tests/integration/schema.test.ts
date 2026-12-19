import { describe, it, expect, beforeAll } from "vitest";
import { db } from "@/db/client";
import { instructors, courses, checkpoints } from "@/db/schema";
import { eq } from "drizzle-orm";

describe("schema", () => {
  beforeAll(async () => {
    await db.delete(checkpoints);
    await db.delete(courses);
    await db.delete(instructors);
  });

  it("stores an instructor, a course, and a checkpoint", async () => {
    const [instructor] = await db
      .insert(instructors)
      .values({ email: "faculty@example.edu" })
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
        accessToken: "tok_test_1",
      })
      .returning();

    expect(checkpoint.status).toBe("draft");
    const found = await db.query.checkpoints.findFirst({
      where: eq(checkpoints.id, checkpoint.id),
    });
    expect(found?.title).toBe("Sampling distributions");
  });
});
