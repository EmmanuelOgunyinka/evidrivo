import { describe, it, expect, beforeEach } from "vitest";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db/client";
import { analysisRuns, clusterMembers, clusters, evidenceStatuses, instructors, reviewEvents } from "@/db/schema";
import { runAnalysis } from "@/server/analysis";
import {
  confirmCluster, markRunReviewed, materialiseStatuses, mergeClusters,
  reassignMember, rejectCluster, splitCluster,
} from "@/server/review";
import { FakeModelProvider } from "@/providers/fake";
import { seedSubmittedCheckpoint } from "../helpers/seed";

beforeEach(async () => { await db.delete(instructors); });

async function analysed() {
  const seed = await seedSubmittedCheckpoint();
  const provider = new FakeModelProvider();
  provider.scriptClusters({
    clusters: [
      {
        label: "Inverts the conditional",
        description: "Reads it backwards.",
        members: [{ responseId: seed.responses[0].id, excerpt: "chance the null hypothesis is true", confidence: 0.9 }],
      },
      {
        label: "Correct conditional reading",
        description: "States it conditionally.",
        members: [{ responseId: seed.responses[1].id, excerpt: "assuming the null hypothesis is correct", confidence: 0.85 }],
      },
    ],
  });
  const runId = await runAnalysis(seed.question.id, provider);
  return { ...seed, runId };
}

describe("cluster review", () => {
  it("confirming a cluster with a status materialises that status for its members", async () => {
    const { runId, instructorId, objective, participants: people } = await analysed();
    const [first] = await db.select().from(clusters).where(eq(clusters.runId, runId));

    await confirmCluster({
      instructorId, clusterId: first.id,
      label: "Inverts the conditional probability", status: "insufficient",
    });
    await materialiseStatuses(runId);

    const row = await db.query.evidenceStatuses.findFirst({
      where: and(
        eq(evidenceStatuses.runId, runId),
        eq(evidenceStatuses.participantId, people[0].id),
        eq(evidenceStatuses.objectiveId, objective.id),
      ),
    });
    expect(row?.status).toBe("insufficient");
    expect(row?.source).toBe("derived");
  });

  it("leaves unconfirmed clusters and the unclustered bucket at review_required", async () => {
    const { runId, participants: people } = await analysed();
    await materialiseStatuses(runId);

    const rows = await db.select().from(evidenceStatuses).where(eq(evidenceStatuses.runId, runId));
    expect(rows).toHaveLength(people.length);
    expect(rows.every((r) => r.status === "review_required")).toBe(true);
  });

  it("a rejected cluster returns its members to review_required", async () => {
    const { runId, instructorId } = await analysed();
    const [first] = await db.select().from(clusters).where(eq(clusters.runId, runId));
    await confirmCluster({ instructorId, clusterId: first.id, label: "x", status: "sufficient" });
    await materialiseStatuses(runId);
    await rejectCluster(instructorId, first.id);
    await materialiseStatuses(runId);

    const members = await db.select().from(clusterMembers)
      .where(eq(clusterMembers.clusterId, first.id));
    const statuses = await db.select().from(evidenceStatuses).where(eq(evidenceStatuses.runId, runId));
    expect(members.length).toBeGreaterThan(0);
    expect(statuses.every((s) => s.status === "review_required")).toBe(true);
  });

  it("splitting moves the named responses into a new unreviewed cluster", async () => {
    const { runId, instructorId, responses: rows } = await analysed();
    const [first] = await db.select().from(clusters).where(eq(clusters.runId, runId));

    const newId = await splitCluster({
      instructorId, clusterId: first.id,
      responseIds: [rows[0].id], newLabel: "Split off",
    });

    const moved = await db.query.clusterMembers.findFirst({
      where: and(eq(clusterMembers.runId, runId), eq(clusterMembers.responseId, rows[0].id)),
    });
    expect(moved?.clusterId).toBe(newId);
    const created = await db.query.clusters.findFirst({ where: eq(clusters.id, newId) });
    expect(created?.state).toBe("unreviewed");
  });

  it("merging moves members and returns the target to unreviewed", async () => {
    const { runId, instructorId } = await analysed();
    const [a, b] = await db.select().from(clusters).where(eq(clusters.runId, runId));
    await confirmCluster({ instructorId, clusterId: b.id, label: "target", status: "sufficient" });

    await mergeClusters({ instructorId, sourceClusterId: a.id, targetClusterId: b.id });

    expect(await db.select().from(clusterMembers).where(eq(clusterMembers.clusterId, b.id)))
      .toHaveLength(2);
    expect(await db.query.clusters.findFirst({ where: eq(clusters.id, a.id) })).toBeUndefined();
    const target = await db.query.clusters.findFirst({ where: eq(clusters.id, b.id) });
    expect(target?.state).toBe("unreviewed");
    expect(target?.confirmedStatus).toBeNull();
  });

  it("reassigning a member into the unclustered bucket sets clusterId to null", async () => {
    const { runId, instructorId, responses: rows } = await analysed();
    await reassignMember({ instructorId, runId, responseId: rows[0].id, toClusterId: null });
    const member = await db.query.clusterMembers.findFirst({
      where: and(eq(clusterMembers.runId, runId), eq(clusterMembers.responseId, rows[0].id)),
    });
    expect(member?.clusterId).toBeNull();
    expect(member?.reassignedByInstructor).toBe(true);
  });

  // C2: `reassignMember`'s lock only proves the caller owns `runId` --
  // nothing previously checked that `toClusterId` belonged to that same
  // run. Reproduction: instructor B (the "victim") confirms a cluster in
  // their own run. Instructor A (the "attacker") calls `reassignMember`
  // against their OWN run, but passes B's confirmed cluster's id as
  // `toClusterId`. Before the fix, this silently wiped B's confirmed
  // judgment (state -> unreviewed, confirmedStatus -> null) even though A
  // never had any access to B's run at all -- and A's own member ended up
  // pointing at a cluster outside their run, invisible in both their
  // cluster list and their unclustered bucket.
  it("C2: reassignMember refuses a toClusterId from a different run and leaves the victim's cluster untouched", async () => {
    const victim = await analysed();
    const attacker = await analysed();

    const [victimCluster] = await db.select().from(clusters).where(eq(clusters.runId, victim.runId));
    await confirmCluster({
      instructorId: victim.instructorId, clusterId: victimCluster.id,
      label: "Victim's confirmed cluster", status: "sufficient",
    });

    await expect(reassignMember({
      instructorId: attacker.instructorId,
      runId: attacker.runId,
      responseId: attacker.responses[0].id,
      toClusterId: victimCluster.id,
    })).rejects.toThrow(/not found/i);

    // The victim's cluster is untouched -- still confirmed, same status.
    const afterVictim = await db.query.clusters.findFirst({ where: eq(clusters.id, victimCluster.id) });
    expect(afterVictim?.state).toBe("confirmed");
    expect(afterVictim?.confirmedStatus).toBe("sufficient");

    // The attacker's own response never moved.
    const attackerMember = await db.query.clusterMembers.findFirst({
      where: and(
        eq(clusterMembers.runId, attacker.runId),
        eq(clusterMembers.responseId, attacker.responses[0].id),
      ),
    });
    expect(attackerMember?.clusterId).not.toBe(victimCluster.id);
  });

  // I3: `mergeClusters` resets its target and `splitCluster` resets its
  // source, but `reassignMember` used to reset only the cluster a member
  // arrived at, never the one it left -- leaving a confirmed cluster's
  // judgment attached to a grouping that no longer describes what was
  // confirmed.
  it("I3: reassigning a member OUT of a confirmed cluster resets that cluster too", async () => {
    const { runId, instructorId, responses: rows } = await analysed();
    const [a, b] = await db.select().from(clusters).where(eq(clusters.runId, runId));

    await confirmCluster({ instructorId, clusterId: a.id, label: "source", status: "sufficient" });

    // rows[0] belongs to cluster a (see `analysed()`'s scripted clusters).
    await reassignMember({ instructorId, runId, responseId: rows[0].id, toClusterId: b.id });

    const source = await db.query.clusters.findFirst({ where: eq(clusters.id, a.id) });
    expect(source?.state).toBe("unreviewed");
    expect(source?.confirmedStatus).toBeNull();
    expect(source?.confirmedAt).toBeNull();
  });

  // F1: reassignMember must not let a response inherit a human judgment
  // that was never made about it under this grouping. Reproduction: cluster
  // A is confirmed "sufficient"; a member of unreviewed cluster B is moved
  // into A through `reassignMember` -- the same operation the UI's "Move to
  // cluster" <select> performs. Before the fix, `materialiseStatuses`
  // immediately derived "sufficient" for the moved participant even though
  // no instructor ever reviewed their response under cluster A's grouping.
  it("F1: reassigning a member into a confirmed cluster resets it to unreviewed, not inheriting its status", async () => {
    const { runId, instructorId, responses: rows, participants: people, objective } = await analysed();
    const [a] = await db.select().from(clusters).where(eq(clusters.runId, runId));

    // a starts with one member (rows[0]); confirm it as "sufficient".
    await confirmCluster({
      instructorId, clusterId: a.id, label: "Inverts the conditional probability", status: "sufficient",
    });

    // b's member (rows[1]) is unreviewed. Move it into the now-confirmed
    // cluster a via the same primary control the UI exposes.
    await reassignMember({ instructorId, runId, responseId: rows[1].id, toClusterId: a.id });

    const clusterA = await db.query.clusters.findFirst({ where: eq(clusters.id, a.id) });
    expect(clusterA?.state).toBe("unreviewed");
    expect(clusterA?.confirmedStatus).toBeNull();
    expect(clusterA?.confirmedAt).toBeNull();

    const movedStatus = await db.query.evidenceStatuses.findFirst({
      where: and(
        eq(evidenceStatuses.runId, runId),
        eq(evidenceStatuses.participantId, people[1].id),
        eq(evidenceStatuses.objectiveId, objective.id),
      ),
    });
    // The moved participant must end at review_required, never the
    // "sufficient" status inherited from the cluster's prior confirmation.
    expect(movedStatus?.status).toBe("review_required");

    // The reset also correctly un-confirms the status of the cluster's
    // original member -- a cluster whose membership changed is a
    // different grouping for everyone in it, not just the new arrival.
    const originalStatus = await db.query.evidenceStatuses.findFirst({
      where: and(
        eq(evidenceStatuses.runId, runId),
        eq(evidenceStatuses.participantId, people[0].id),
        eq(evidenceStatuses.objectiveId, objective.id),
      ),
    });
    expect(originalStatus?.status).toBe("review_required");
  });

  // F2: splitCluster leaves the source cluster's confirmed judgment
  // attached to a grouping whose membership just changed underneath it.
  it("F2: splitting a confirmed two-member cluster resets BOTH resulting clusters to unreviewed", async () => {
    const seed = await seedSubmittedCheckpoint();
    const provider = new FakeModelProvider();
    provider.scriptClusters({
      clusters: [{
        label: "Shared misconception",
        description: "Two responses, one cluster.",
        members: [
          { responseId: seed.responses[0].id, excerpt: "chance the null hypothesis is true", confidence: 0.9 },
          { responseId: seed.responses[1].id, excerpt: "assuming the null hypothesis is correct", confidence: 0.85 },
        ],
      }],
    });
    const runId = await runAnalysis(seed.question.id, provider);
    const [cluster] = await db.select().from(clusters).where(eq(clusters.runId, runId));

    await confirmCluster({
      instructorId: seed.instructorId, clusterId: cluster.id, label: "x", status: "insufficient",
    });

    const newClusterId = await splitCluster({
      instructorId: seed.instructorId, clusterId: cluster.id,
      responseIds: [seed.responses[0].id], newLabel: "Split off",
    });

    const source = await db.query.clusters.findFirst({ where: eq(clusters.id, cluster.id) });
    const created = await db.query.clusters.findFirst({ where: eq(clusters.id, newClusterId) });

    expect(source?.state).toBe("unreviewed");
    expect(source?.confirmedStatus).toBeNull();
    expect(created?.state).toBe("unreviewed");
    expect(created?.confirmedStatus).toBeNull();
  });

  it("REFUSES to mark a run reviewed while the unclustered bucket is non-empty", async () => {
    const { runId, instructorId } = await analysed();
    const unclustered = await db.select().from(clusterMembers)
      .where(and(eq(clusterMembers.runId, runId), isNull(clusterMembers.clusterId)));
    expect(unclustered.length).toBeGreaterThan(0);

    await expect(markRunReviewed(instructorId, runId)).rejects.toThrow(/unclustered/i);
    const run = await db.query.analysisRuns.findFirst({ where: eq(analysisRuns.id, runId) });
    expect(run?.reviewedAt).toBeNull();
  });

  it("allows marking reviewed when the instructor explicitly dismisses the bucket", async () => {
    const { runId, instructorId } = await analysed();
    await markRunReviewed(instructorId, runId, { dismissUnclustered: true });
    const run = await db.query.analysisRuns.findFirst({ where: eq(analysisRuns.id, runId) });
    expect(run?.reviewedAt).not.toBeNull();
  });

  it("records every review action as an immutable event", async () => {
    const { runId, instructorId } = await analysed();
    const [first] = await db.select().from(clusters).where(eq(clusters.runId, runId));
    await confirmCluster({ instructorId, clusterId: first.id, label: "renamed", status: "mixed" });
    await rejectCluster(instructorId, first.id);

    const events = await db.select().from(reviewEvents).where(eq(reviewEvents.runId, runId));
    expect(events.map((e) => e.action)).toEqual(["cluster.confirmed", "cluster.rejected"]);
    expect(events[0].newValue).toMatchObject({ status: "mixed" });
  });

  it("refuses cross-instructor review of another instructor's run", async () => {
    const { runId } = await analysed();
    const [stranger] = await db.insert(instructors).values({ email: "s@example.edu" }).returning();
    await expect(markRunReviewed(stranger.id, runId, { dismissUnclustered: true }))
      .rejects.toThrow(/not found/i);
  });
});
