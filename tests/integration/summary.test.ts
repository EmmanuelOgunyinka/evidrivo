import { describe, it, expect, beforeEach } from "vitest";
import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import {
  auditEvents, clusters, courses, evidenceStatuses, instructors, questions, responses, reviewEvents,
} from "@/db/schema";
import { runAnalysis } from "@/server/analysis";
import { confirmCluster, materialiseStatuses } from "@/server/review";
import { classSummary, overrideStatus, participantDetail } from "@/server/summary";
import { FakeModelProvider } from "@/providers/fake";
import { seedSubmittedCheckpoint } from "../helpers/seed";

beforeEach(async () => { await db.delete(instructors); });

describe("class summary", () => {
  it("counts every participant against the objective, never ranking them", async () => {
    const seed = await seedSubmittedCheckpoint();
    const provider = new FakeModelProvider();
    provider.scriptClusters({
      clusters: [{
        label: "Inverts the conditional", description: "d",
        members: [{ responseId: seed.responses[0].id, excerpt: "chance the null hypothesis is true", confidence: 0.9 }],
      }],
    });
    const runId = await runAnalysis(seed.question.id, provider);
    const [cluster] = await db.select().from(clusters).where(eq(clusters.runId, runId));
    await confirmCluster({
      instructorId: seed.instructorId, clusterId: cluster.id,
      label: "Inverts the conditional probability", status: "insufficient",
    });

    const summary = await classSummary(seed.instructorId, seed.checkpointId);
    const objective = summary.objectives[0];
    const total = Object.values(objective.counts).reduce((a, b) => a + b, 0);
    expect(total).toBe(seed.participants.length);
    expect(objective.counts.insufficient).toBe(1);
    expect(objective.counts.review_required).toBe(seed.participants.length - 1);
    expect(summary).not.toHaveProperty("ranking");
    expect(summary).not.toHaveProperty("classScore");
  });

  /**
   * F3: several questions can map to the same objective, so a participant
   * can carry several `evidence_statuses` rows for one (participant,
   * objective) pair -- one per contributing run. `seedSubmittedCheckpoint`
   * only creates one question, so build the second one directly here.
   */
  async function addSecondQuestion(seed: Awaited<ReturnType<typeof seedSubmittedCheckpoint>>) {
    const [q2] = await db.insert(questions).values({
      checkpointId: seed.checkpointId,
      kind: "diagnose_error",
      position: 2,
      draftText: "Second question mapped to the same objective.",
      text: "Second question mapped to the same objective.",
      objectiveId: seed.objective.id,
      provenance: "accepted_as_drafted",
      approvedAt: new Date(),
    }).returning();

    const [q2Response] = await db.insert(responses).values({
      participantId: seed.participants[0].id,
      questionId: q2.id,
      text: "A second answer from the same participant.",
    }).returning();

    return { question: q2, response: q2Response };
  }

  it("F3: an objective covered by several questions takes the most cautious status -- insufficient beats sufficient", async () => {
    const seed = await seedSubmittedCheckpoint();
    const { question: q2, response: q2Response } = await addSecondQuestion(seed);

    // Question 1: participant 0's response confirmed sufficient.
    const provider1 = new FakeModelProvider();
    provider1.scriptClusters({
      clusters: [{
        label: "Correct reasoning", description: "d",
        members: [{ responseId: seed.responses[0].id, excerpt: "assuming the null hypothesis", confidence: 0.9 }],
      }],
    });
    const run1 = await runAnalysis(seed.question.id, provider1);
    const [cluster1] = await db.select().from(clusters).where(eq(clusters.runId, run1));
    await confirmCluster({
      instructorId: seed.instructorId, clusterId: cluster1.id, label: "Correct", status: "sufficient",
    });

    // Question 2: the SAME participant's response to the second question
    // confirmed insufficient.
    const provider2 = new FakeModelProvider();
    provider2.scriptClusters({
      clusters: [{
        label: "Flawed reasoning", description: "d",
        members: [{ responseId: q2Response.id, excerpt: "a second excerpt", confidence: 0.9 }],
      }],
    });
    const run2 = await runAnalysis(q2.id, provider2);
    const [cluster2] = await db.select().from(clusters).where(eq(clusters.runId, run2));
    await confirmCluster({
      instructorId: seed.instructorId, clusterId: cluster2.id, label: "Flawed", status: "insufficient",
    });

    const summary = await classSummary(seed.instructorId, seed.checkpointId);
    const objective = summary.objectives.find((o) => o.id === seed.objective.id);

    // Precedence: review_required > insufficient > mixed > sufficient.
    // Participant 0 has one "sufficient" row and one "insufficient" row --
    // insufficient wins, so the objective must NOT report them sufficient.
    expect(objective?.counts.insufficient).toBe(1);
    expect(objective?.counts.sufficient).toBe(0);
    // The other two participants only answered question 1 and were never
    // clustered/confirmed, so they stay review_required.
    expect(objective?.counts.review_required).toBe(seed.participants.length - 1);
  });

  it("F3: review_required beats every other status in the precedence, including a confirmed sufficient row", async () => {
    const seed = await seedSubmittedCheckpoint();
    const { question: q2 } = await addSecondQuestion(seed);

    // Question 1: participant 0's response confirmed sufficient.
    const provider1 = new FakeModelProvider();
    provider1.scriptClusters({
      clusters: [{
        label: "Correct reasoning", description: "d",
        members: [{ responseId: seed.responses[0].id, excerpt: "assuming the null hypothesis", confidence: 0.9 }],
      }],
    });
    const run1 = await runAnalysis(seed.question.id, provider1);
    const [cluster1] = await db.select().from(clusters).where(eq(clusters.runId, run1));
    await confirmCluster({
      instructorId: seed.instructorId, clusterId: cluster1.id, label: "Correct", status: "sufficient",
    });

    // Question 2: the same participant's response is left unclustered and
    // unreviewed -- review_required.
    const provider2 = new FakeModelProvider();
    provider2.scriptClusters({ clusters: [] });
    const run2 = await runAnalysis(q2.id, provider2);
    await materialiseStatuses(run2);
    // Sanity: this run really did produce review_required for q2Response's
    // participant before the objective-level aggregation runs.
    const q2Status = await db.query.evidenceStatuses.findFirst({
      where: and(eq(evidenceStatuses.runId, run2), eq(evidenceStatuses.participantId, seed.participants[0].id)),
    });
    expect(q2Status?.status).toBe("review_required");

    const summary = await classSummary(seed.instructorId, seed.checkpointId);
    const objective = summary.objectives.find((o) => o.id === seed.objective.id);

    // review_required wins over the confirmed "sufficient" row from
    // question 1 -- the objective must not be reported sufficient just
    // because one of its two contributing questions was.
    expect(objective?.counts.sufficient).toBe(0);
    expect(objective?.counts.review_required).toBe(seed.participants.length);
  });

  it("an instructor override wins and survives re-materialisation", async () => {
    const seed = await seedSubmittedCheckpoint();
    const provider = new FakeModelProvider();
    provider.scriptClusters({ clusters: [] });
    const runId = await runAnalysis(seed.question.id, provider);
    await materialiseStatuses(runId);

    await overrideStatus({
      instructorId: seed.instructorId, participantId: seed.participants[0].id,
      objectiveId: seed.objective.id, runId, status: "sufficient",
      note: "Explained it correctly in different words.",
    });

    await materialiseStatuses(runId);

    const row = await db.query.evidenceStatuses.findFirst({
      where: and(
        eq(evidenceStatuses.runId, runId),
        eq(evidenceStatuses.participantId, seed.participants[0].id),
      ),
    });
    expect(row?.status).toBe("sufficient");
    expect(row?.source).toBe("instructor");
  });

  it("records the override as an immutable event with the prior value", async () => {
    const seed = await seedSubmittedCheckpoint();
    const provider = new FakeModelProvider();
    provider.scriptClusters({ clusters: [] });
    const runId = await runAnalysis(seed.question.id, provider);
    await materialiseStatuses(runId);

    await overrideStatus({
      instructorId: seed.instructorId, participantId: seed.participants[0].id,
      objectiveId: seed.objective.id, runId, status: "mixed",
    });

    const [event] = await db.select().from(reviewEvents)
      .where(eq(reviewEvents.action, "status.overridden"));
    expect(event.priorValue).toMatchObject({ status: "review_required" });
    expect(event.newValue).toMatchObject({ status: "mixed" });
  });

  // M3: `overrideStatus` validated that the participant belongs to the
  // caller and that the run belongs to the caller, independently -- but
  // never that the two belong to the SAME checkpoint. Self-inflicted
  // only (both ids already have to belong to this same instructor), but
  // reproduced here by putting checkpoints A and B under one instructor
  // so ownership checks alone cannot catch the mismatch -- only an
  // explicit checkpoint-match check can.
  it("M3: refuses when the participant and the run belong to different checkpoints, even under the same instructor", async () => {
    const a = await seedSubmittedCheckpoint();
    const b = await seedSubmittedCheckpoint();
    await db.update(courses).set({ instructorId: a.instructorId }).where(eq(courses.id, b.courseId));

    const provider = new FakeModelProvider();
    provider.scriptClusters({ clusters: [] });
    const runA = await runAnalysis(a.question.id, provider);

    await expect(overrideStatus({
      instructorId: a.instructorId,
      participantId: b.participants[0].id, // belongs to checkpoint B
      objectiveId: b.objective.id,
      runId: runA, // belongs to checkpoint A
      status: "sufficient",
    })).rejects.toThrow(/not found/i);

    const row = await db.query.evidenceStatuses.findFirst({
      where: and(eq(evidenceStatuses.runId, runA), eq(evidenceStatuses.participantId, b.participants[0].id)),
    });
    expect(row).toBeUndefined();
  });

  // F4: a rerun creates a brand new run id, and materialiseStatuses(newRunId)
  // starts every participant with nothing on that row. Without carry-forward
  // this silently reverted the instructor's override the moment the run was
  // re-analysed.
  it("F4: an instructor override on run 1 survives a rerun of the same question onto run 2", async () => {
    const seed = await seedSubmittedCheckpoint();
    const provider = new FakeModelProvider();
    provider.scriptClusters({ clusters: [] });

    const run1 = await runAnalysis(seed.question.id, provider);
    await materialiseStatuses(run1);

    await overrideStatus({
      instructorId: seed.instructorId, participantId: seed.participants[0].id,
      objectiveId: seed.objective.id, runId: run1, status: "sufficient",
    });

    // Rerun analysis on the SAME question -- same unchanged responses,
    // reclustered. This must create a distinct run id (runs are immutable).
    const run2 = await runAnalysis(seed.question.id, provider);
    expect(run2).not.toBe(run1);

    const carriedCount = await materialiseStatuses(run2);
    expect(carriedCount).toBe(1);

    const row = await db.query.evidenceStatuses.findFirst({
      where: and(
        eq(evidenceStatuses.runId, run2),
        eq(evidenceStatuses.participantId, seed.participants[0].id),
        eq(evidenceStatuses.objectiveId, seed.objective.id),
      ),
    });
    expect(row?.status).toBe("sufficient");
    expect(row?.source).toBe("instructor");

    // Every other participant, who never had an override, still starts
    // the new run at review_required -- carry-forward is scoped to
    // exactly the (participant, objective) pairs a human actually set.
    const otherRow = await db.query.evidenceStatuses.findFirst({
      where: and(
        eq(evidenceStatuses.runId, run2),
        eq(evidenceStatuses.participantId, seed.participants[1].id),
        eq(evidenceStatuses.objectiveId, seed.objective.id),
      ),
    });
    expect(otherRow?.status).toBe("review_required");
    expect(otherRow?.source).toBe("derived");

    // An audit event records that the carry happened -- ids, counts, and
    // enum values only, scoped to the new run.
    const [auditEvent] = await db.select().from(auditEvents)
      .where(and(eq(auditEvents.action, "status.carried_forward"), eq(auditEvents.subjectId, run2)));
    expect(auditEvent).toBeDefined();
    expect(auditEvent.metadata).toMatchObject({ objectiveId: seed.objective.id, carriedCount: 1 });
  });

  it("participantDetail returns the pseudonym and never a name field", async () => {
    const seed = await seedSubmittedCheckpoint();
    const detail = await participantDetail(seed.instructorId, seed.participants[0].id);
    expect(detail.participant.label).toMatch(/^P-\d{3}$/);
    expect(Object.keys(detail.participant)).not.toContain("name");
  });

  it("refuses cross-instructor access to a participant", async () => {
    const seed = await seedSubmittedCheckpoint();
    const [stranger] = await db.insert(instructors).values({ email: "s@example.edu" }).returning();
    await expect(participantDetail(stranger.id, seed.participants[0].id))
      .rejects.toThrow(/not found/i);
  });
});
