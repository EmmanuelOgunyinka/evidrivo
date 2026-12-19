import { describe, it, expect, beforeAll } from "vitest";
import { db } from "@/db/client";
import {
  instructors,
  courses,
  checkpoints,
  questions,
  analysisRuns,
  clusters,
  reviewEvents,
} from "@/db/schema";
import { eq } from "drizzle-orm";

/**
 * Covers I5: `clusters.confirmedBy` and `reviewEvents.instructorId` must
 * not block an instructor's deletion just because they confirmed a
 * cluster or recorded a review event on a course they don't own (a
 * co-taught section, department admin, or transferred instructor). Per
 * the owner ruling, both null out on delete; the confirmation/review
 * record survives, only the attribution is cleared. `audit_events`
 * (untouched here) carries the permanent record.
 */
describe("instructor deletion", () => {
  beforeAll(async () => {
    await db.delete(checkpoints);
    await db.delete(courses);
    await db.delete(instructors);
  });

  it("nulls out a non-owning instructor's cluster confirmation and review event instead of blocking the delete", async () => {
    const [owner] = await db
      .insert(instructors)
      .values({ email: "owner@example.edu" })
      .returning();
    const [reviewer] = await db
      .insert(instructors)
      .values({ email: "reviewer@example.edu" })
      .returning();

    const [course] = await db
      .insert(courses)
      .values({ instructorId: owner.id, name: "STAT 301", term: "Fall 2026" })
      .returning();
    const [checkpoint] = await db
      .insert(checkpoints)
      .values({
        courseId: course.id,
        title: "Hypothesis testing",
        assignmentText: "Explain a p-value.",
        accessToken: "tok_del_1",
      })
      .returning();
    const [question] = await db
      .insert(questions)
      .values({
        checkpointId: checkpoint.id,
        kind: "explain_reasoning",
        position: 1,
        text: "What is a p-value?",
        provenance: "authored",
      })
      .returning();
    const [run] = await db
      .insert(analysisRuns)
      .values({
        questionId: question.id,
        modelId: "test-model",
        policyVersion: "v1",
        schemaVersion: "v1",
        inputHash: "hash1",
      })
      .returning();

    // Instructor B (the co-teacher / department admin, not the course
    // owner) confirms a cluster and records a review event on
    // instructor A's course.
    const [cluster] = await db
      .insert(clusters)
      .values({
        runId: run.id,
        modelLabel: "Correct definition",
        modelDescription: "Responses that correctly define a p-value.",
        confirmedBy: reviewer.id,
        confirmedStatus: "sufficient",
      })
      .returning();
    const [reviewEvent] = await db
      .insert(reviewEvents)
      .values({
        instructorId: reviewer.id,
        runId: run.id,
        clusterId: cluster.id,
        action: "confirm_cluster",
      })
      .returning();

    await db.delete(instructors).where(eq(instructors.id, reviewer.id));

    const survivingOwner = await db.query.instructors.findFirst({
      where: eq(instructors.id, owner.id),
    });
    expect(survivingOwner).toBeDefined();

    const survivingCluster = await db.query.clusters.findFirst({
      where: eq(clusters.id, cluster.id),
    });
    expect(survivingCluster).toBeDefined();
    expect(survivingCluster?.confirmedBy).toBeNull();
    expect(survivingCluster?.confirmedStatus).toBe("sufficient");

    const survivingReviewEvent = await db.query.reviewEvents.findFirst({
      where: eq(reviewEvents.id, reviewEvent.id),
    });
    expect(survivingReviewEvent).toBeDefined();
    expect(survivingReviewEvent?.instructorId).toBeNull();
    expect(survivingReviewEvent?.action).toBe("confirm_cluster");
  });
});
