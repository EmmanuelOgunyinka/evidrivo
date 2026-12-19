import { describe, it, expect, beforeAll } from "vitest";
import { db } from "@/db/client";
import {
  instructors,
  courses,
  checkpoints,
  objectives,
  questions,
  participants,
  responses,
  analysisRuns,
  clusters,
  clusterMembers,
} from "@/db/schema";
import { eq } from "drizzle-orm";

/**
 * Covers I4: every `many(...)` relation declared in src/db/schema.ts must
 * have a matching `one(...)` on the referencing table (and vice versa),
 * or `db.query.<table>.findFirst({ with })` throws at request time even
 * though it typechecks cleanly. This test actually executes nested
 * `with:` queries across every pair the brief and the finding call out:
 * courses <-> checkpoints, checkpoints <-> objectives/questions/
 * participants, participants <-> responses, and
 * analysisRuns <-> clusters <-> clusterMembers <-> responses.
 */
describe("schema relations", () => {
  beforeAll(async () => {
    await db.delete(checkpoints);
    await db.delete(courses);
    await db.delete(instructors);
  });

  it("resolves nested `with` queries across the full run/cluster/member/response graph", async () => {
    const [instructor] = await db
      .insert(instructors)
      .values({ email: "relations@example.edu" })
      .returning();

    const [course] = await db
      .insert(courses)
      .values({ instructorId: instructor.id, name: "STAT 201", term: "Fall 2026" })
      .returning();

    const [checkpoint] = await db
      .insert(checkpoints)
      .values({
        courseId: course.id,
        title: "Confidence intervals",
        assignmentText: "Explain a 95% confidence interval.",
        accessToken: "tok_relations_1",
      })
      .returning();

    const [objective] = await db
      .insert(objectives)
      .values({ checkpointId: checkpoint.id, position: 1, text: "Interpret a confidence interval." })
      .returning();

    const [question] = await db
      .insert(questions)
      .values({
        checkpointId: checkpoint.id,
        kind: "explain_reasoning",
        position: 1,
        text: "What does a 95% confidence interval mean?",
        objectiveId: objective.id,
        provenance: "authored",
      })
      .returning();

    const [participant] = await db
      .insert(participants)
      .values({ checkpointId: checkpoint.id, label: "P-001", linkTokenHash: "hash_relations_1" })
      .returning();

    const [response] = await db
      .insert(responses)
      .values({
        participantId: participant.id,
        questionId: question.id,
        text: "It means we'd expect the true mean to fall in the interval 95% of the time.",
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

    const [cluster] = await db
      .insert(clusters)
      .values({
        runId: run.id,
        modelLabel: "Correct interpretation",
        modelDescription: "Responses that correctly describe confidence intervals.",
      })
      .returning();

    await db.insert(clusterMembers).values({
      clusterId: cluster.id,
      runId: run.id,
      responseId: response.id,
      confidence: 0.9,
    });

    const foundCourse = await db.query.courses.findFirst({
      where: eq(courses.id, course.id),
      with: {
        checkpoints: {
          with: { objectives: true, questions: true, participants: true },
        },
      },
    });
    expect(foundCourse?.checkpoints).toHaveLength(1);
    expect(foundCourse?.checkpoints[0].objectives).toHaveLength(1);
    expect(foundCourse?.checkpoints[0].questions).toHaveLength(1);
    expect(foundCourse?.checkpoints[0].participants).toHaveLength(1);

    const foundParticipant = await db.query.participants.findFirst({
      where: eq(participants.id, participant.id),
      with: { responses: true },
    });
    expect(foundParticipant?.responses).toHaveLength(1);
    expect(foundParticipant?.responses[0].id).toBe(response.id);

    const foundRun = await db.query.analysisRuns.findFirst({
      where: eq(analysisRuns.id, run.id),
      with: {
        clusters: {
          with: { members: { with: { response: true } } },
        },
      },
    });
    expect(foundRun?.clusters).toHaveLength(1);
    expect(foundRun?.clusters[0].members).toHaveLength(1);
    expect(foundRun?.clusters[0].members[0].response?.id).toBe(response.id);
  });
});
