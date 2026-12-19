import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import {
  analysisRuns, auditEvents, clusterMembers, clusters, jobs, responses,
} from "@/db/schema";
import { runAnalysis } from "@/server/analysis";
import { enqueue, runDueJobs } from "@/server/jobs";
import { FakeModelProvider } from "@/providers/fake";
import { __setProvider } from "@/providers";
import * as validateModule from "@/assessment-engine/validate";
import { clearSeeded, seedSubmittedCheckpoint } from "../helpers/seed";

// Alias so the assertions below read naturally. The helper is the contract;
// this file adds nothing to it.
const seed = seedSubmittedCheckpoint;

beforeEach(async () => { await clearSeeded(); });
afterEach(() => { vi.restoreAllMocks(); __setProvider(null); });

describe("runAnalysis", () => {
  it("preserves every response for individual review when the model returns no groups", async () => {
    const { question, responses: rows } = await seed();
    const provider = new FakeModelProvider();
    provider.scriptClusters({ clusters: [] });

    const runId = await runAnalysis(question.id, provider);
    const [run] = await db.select().from(analysisRuns).where(eq(analysisRuns.id, runId));
    expect(run.state).toBe("succeeded");
    expect(run.rawOutput).toEqual({ clusters: [] });
    expect(await db.select().from(clusters).where(eq(clusters.runId, runId))).toHaveLength(0);

    const members = await db.select().from(clusterMembers).where(eq(clusterMembers.runId, runId));
    expect(members.map((m) => m.responseId).sort()).toEqual(rows.map((r) => r.id).sort());
    expect(members.every((m) => m.clusterId === null && m.excerpt === null)).toBe(true);
  });

  it("persists a succeeded run with clusters and an unclustered member", async () => {
    const { question, responses: rows } = await seed();
    const provider = new FakeModelProvider();
    provider.scriptClusters({
      clusters: [
        {
          label: "Inverts the conditional",
          description: "Reads it backwards.",
          members: [{ responseId: rows[0].id, excerpt: "chance the null hypothesis is true", confidence: 0.9 }],
        },
        {
          label: "Correct conditional reading",
          description: "States it conditionally.",
          members: [{ responseId: rows[1].id, excerpt: "assuming the null hypothesis is correct", confidence: 0.85 }],
        },
      ],
    });

    const runId = await runAnalysis(question.id, provider);
    const [run] = await db.select().from(analysisRuns).where(eq(analysisRuns.id, runId));
    expect(run.state).toBe("succeeded");
    expect(run.modelId).toBe("fake-model");
    expect(run.policyVersion).toBe("clustering-v2");

    const members = await db.select().from(clusterMembers).where(eq(clusterMembers.runId, runId));
    expect(members).toHaveLength(3);
    const unclustered = members.filter((m) => m.clusterId === null);
    expect(unclustered).toHaveLength(1);
    expect(unclustered[0].responseId).toBe(rows[2].id);

    const savedClusters = await db.select().from(clusters).where(eq(clusters.runId, runId));
    expect(savedClusters).toHaveLength(2);
    expect(savedClusters.every((c) => c.state === "unreviewed")).toBe(true);
    expect(savedClusters.every((c) => c.confirmedStatus === null)).toBe(true);
  });

  it("marks the run failed and writes no clusters when a gate rejects the output", async () => {
    const { question } = await seed();
    const provider = new FakeModelProvider();
    provider.scriptClusters({
      clusters: [{ label: "Likely AI-generated", description: "x", members: [] }],
    });

    const runId = await runAnalysis(question.id, provider);
    const [run] = await db.select().from(analysisRuns).where(eq(analysisRuns.id, runId));
    expect(run.state).toBe("failed");
    expect(run.failureGate).toBe("prohibited");
    expect(await db.select().from(clusters).where(eq(clusters.runId, runId))).toHaveLength(0);
  });

  it("creates a new run rather than mutating the previous one", async () => {
    const { question, responses: rows } = await seed();
    const provider = new FakeModelProvider();
    provider.scriptClusters({
      clusters: [{
        label: "One bucket", description: "All together.",
        members: rows.map((r) => ({ responseId: r.id, excerpt: r.text.slice(0, 12), confidence: 0.8 })),
      }],
    });

    const first = await runAnalysis(question.id, provider);
    const second = await runAnalysis(question.id, provider);
    expect(second).not.toBe(first);

    const all = await db.select().from(analysisRuns).where(eq(analysisRuns.questionId, question.id));
    expect(all).toHaveLength(2);
    const [original] = all.filter((r) => r.id === first);
    expect(original.state).toBe("succeeded");
  });

  it("records the same input hash for the same inputs, so reruns are comparable", async () => {
    const { question, responses: rows } = await seed();
    const provider = new FakeModelProvider();
    provider.scriptClusters({
      clusters: [{
        label: "One bucket", description: "All together.",
        members: rows.map((r) => ({ responseId: r.id, excerpt: r.text.slice(0, 12), confidence: 0.8 })),
      }],
    });
    const a = await runAnalysis(question.id, provider);
    const b = await runAnalysis(question.id, provider);
    const runs = await db.select().from(analysisRuns).where(eq(analysisRuns.questionId, question.id));
    const hashes = new Set(runs.map((r) => r.inputHash));
    expect(hashes.size).toBe(1);
    expect([a, b]).toHaveLength(2);
  });

  it("fails the run when there are no submitted responses", async () => {
    const { question } = await seed();
    await db.delete(responses).where(eq(responses.questionId, question.id));
    const provider = new FakeModelProvider();
    const runId = await runAnalysis(question.id, provider);
    const [run] = await db.select().from(analysisRuns).where(eq(analysisRuns.id, runId));
    expect(run.state).toBe("failed");
    expect(run.failureGate).toBe("completeness");
  });

  it("marks the run failed with gate 'provider' and rethrows on a provider error, leaving no run pending", async () => {
    const { question } = await seed();
    const provider = new FakeModelProvider();
    provider.scriptError(new Error("upstream timeout"));

    await expect(runAnalysis(question.id, provider)).rejects.toThrow("upstream timeout");

    const runs = await db.select().from(analysisRuns).where(eq(analysisRuns.questionId, question.id));
    expect(runs).toHaveLength(1);
    expect(runs[0].state).toBe("failed");
    expect(runs[0].failureGate).toBe("provider");
    expect(runs[0].failureMessage).toContain("upstream timeout");
    expect(runs.some((r) => r.state === "pending")).toBe(false);
  });

  // I3: a throw inside the persistence transaction must not strand the run
  // row `pending` -- Drizzle rolls the transaction's own writes back, but
  // without an explicit catch here the exception would simply escape with
  // the run row exactly where the initial insert left it.
  it("marks the run failed with gate 'persistence' and rethrows when the persistence transaction throws, leaving no run pending", async () => {
    const { question, responses: rows } = await seed();
    const provider = new FakeModelProvider();
    provider.scriptClusters({
      clusters: [{
        label: "One bucket", description: "All together.",
        members: rows.map((r) => ({ responseId: r.id, excerpt: r.text.slice(0, 12), confidence: 0.8 })),
      }],
    });

    vi.spyOn(db, "transaction").mockImplementationOnce(() => {
      throw new Error("connection dropped mid-transaction");
    });

    await expect(runAnalysis(question.id, provider)).rejects.toThrow("connection dropped mid-transaction");

    const runs = await db.select().from(analysisRuns).where(eq(analysisRuns.questionId, question.id));
    expect(runs).toHaveLength(1);
    expect(runs[0].state).toBe("failed");
    expect(runs[0].failureGate).toBe("persistence");
    expect(runs[0].failureMessage).toContain("connection dropped mid-transaction");
    expect(runs.some((r) => r.state === "pending")).toBe(false);

    // Nothing should have been persisted from the rolled-back transaction.
    expect(await db.select().from(clusters).where(eq(clusters.runId, runs[0].id))).toHaveLength(0);
  });

  // M2: `validateClusterSet` used to be the one step between the provider
  // call and the persistence transaction with no try/catch around it --
  // every other step in this function fails the run and rethrows on an
  // unexpected throw; this one let an unexpected throw from the gates
  // escape with the run row left `pending`, which the job queue then
  // retries up to 5 times, stranding another row and billing another
  // model call on each attempt.
  it("marks the run failed with gate 'completeness' and rethrows when cluster-set validation throws unexpectedly", async () => {
    const { question, responses: rows } = await seed();
    const provider = new FakeModelProvider();
    provider.scriptClusters({
      clusters: [{
        label: "One bucket", description: "All together.",
        members: rows.map((r) => ({ responseId: r.id, excerpt: r.text.slice(0, 12), confidence: 0.8 })),
      }],
    });

    vi.spyOn(validateModule, "validateClusterSet").mockImplementationOnce(() => {
      throw new Error("unexpected validation crash");
    });

    await expect(runAnalysis(question.id, provider)).rejects.toThrow("unexpected validation crash");

    const runs = await db.select().from(analysisRuns).where(eq(analysisRuns.questionId, question.id));
    expect(runs).toHaveLength(1);
    expect(runs[0].state).toBe("failed");
    expect(runs[0].failureGate).toBe("completeness");
    expect(runs[0].failureMessage).toContain("unexpected validation crash");
    expect(runs.some((r) => r.state === "pending")).toBe(false);
  });

  // I4: a gate failure must not resolve as a silent success. Review
  // screens only load `state = "succeeded"` runs, so without this an
  // instructor sees a checkpoint with no clusters, the job log says
  // success, and no audit trail explains why.
  it("records an audit event when a gate failure fails the run", async () => {
    const { question } = await seed();
    const provider = new FakeModelProvider();
    provider.scriptClusters({
      clusters: [{ label: "Likely AI-generated", description: "x", members: [] }],
    });

    const runId = await runAnalysis(question.id, provider);

    const events = await db.select().from(auditEvents)
      .where(eq(auditEvents.subjectId, runId));
    expect(events).toHaveLength(1);
    expect(events[0].actorType).toBe("system");
    expect(events[0].action).toBe("analysis.gate_failed");
    expect(events[0].subjectType).toBe("analysis_run");
    expect(events[0].metadata).toEqual({ gate: "prohibited" });
  });

  // I5: nothing else proves the analysis job actually runs end to end. If a
  // later task's cron route omits `import "@/server/analysis"`, every
  // analysis job dies permanently on first sweep. This exercises handler
  // registration, payload shape, and the Task 11/12 interaction together.
  it("runs end to end through the job runner: enqueue -> runDueJobs -> a succeeded run with clusters", async () => {
    const { question, responses: rows } = await seed();
    const provider = new FakeModelProvider();
    provider.scriptClusters({
      clusters: [{
        label: "One bucket", description: "All together.",
        members: rows.map((r) => ({ responseId: r.id, excerpt: r.text.slice(0, 12), confidence: 0.8 })),
      }],
    });
    __setProvider(provider);

    await db.delete(jobs);
    const jobId = await enqueue("analysis", { questionId: question.id });
    expect(jobId).not.toBeNull();

    const result = await runDueJobs();
    expect(result).toEqual({ ran: 1, failed: 0 });

    const [job] = await db.select().from(jobs).where(eq(jobs.id, jobId!));
    expect(job.state).toBe("succeeded");

    const runs = await db.select().from(analysisRuns).where(eq(analysisRuns.questionId, question.id));
    expect(runs).toHaveLength(1);
    expect(runs[0].state).toBe("succeeded");

    const savedClusters = await db.select().from(clusters).where(eq(clusters.runId, runs[0].id));
    expect(savedClusters).toHaveLength(1);
  });
});
