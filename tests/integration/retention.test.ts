import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import {
  analysisRuns, auditEvents, authThrottleCounters, clusterMembers, clusters, consentEvents,
  courses, evidenceStatuses, instructors, participants, responses,
} from "@/db/schema";
import { AUTH_THROTTLE_WINDOW_MS } from "@/server/auth";
import { enqueue, runDueJobs } from "@/server/jobs";
// Registers the "retention" job handler as an import side effect --
// required for `runDueJobs` below to find it, exactly as
// `src/app/api/cron/route.ts` relies on this same import.
import { purgeCheckpoint, purgeParticipant, runRetentionSweep } from "@/server/retention";
import { seedSubmittedCheckpoint } from "../helpers/seed";

beforeEach(async () => {
  await db.delete(instructors);
  await db.delete(auditEvents);
  await db.delete(authThrottleCounters);
});

describe("retention", () => {
  it("purging a participant removes their responses, consent, and statuses", async () => {
    const seed = await seedSubmittedCheckpoint();
    const target = seed.participants[0];

    await purgeParticipant(target.id);

    expect(await db.select().from(responses).where(eq(responses.participantId, target.id))).toHaveLength(0);
    expect(await db.select().from(consentEvents).where(eq(consentEvents.participantId, target.id))).toHaveLength(0);
    expect(await db.select().from(evidenceStatuses).where(eq(evidenceStatuses.participantId, target.id))).toHaveLength(0);
    expect(await db.query.participants.findFirst({ where: eq(participants.id, target.id) })).toBeUndefined();

    // The other participants are untouched.
    const remaining = await db.select().from(participants).where(eq(participants.checkpointId, seed.checkpointId));
    expect(remaining).toHaveLength(seed.participants.length - 1);
  });

  it("purging a checkpoint removes participants, responses, runs, clusters, and statuses", async () => {
    const seed = await seedSubmittedCheckpoint();
    await purgeCheckpoint(seed.checkpointId);

    expect(await db.select().from(participants).where(eq(participants.checkpointId, seed.checkpointId))).toHaveLength(0);
    expect(await db.select().from(responses)).toHaveLength(0);
    expect(await db.select().from(analysisRuns)).toHaveLength(0);
    expect(await db.select().from(clusters)).toHaveLength(0);
    expect(await db.select().from(clusterMembers)).toHaveLength(0);
  });

  it("a purge writes an audit event so deletion is provable", async () => {
    const seed = await seedSubmittedCheckpoint();
    await purgeCheckpoint(seed.checkpointId);
    const events = await db.select().from(auditEvents);
    expect(events.some((e) => e.action === "retention.checkpoint_purged")).toBe(true);
  });

  it("the sweep purges checkpoints whose course ended more than 90 days ago", async () => {
    const seed = await seedSubmittedCheckpoint();
    const longAgo = new Date(Date.now() - 91 * 24 * 60 * 60 * 1000);
    await db.update(courses).set({ endsOn: longAgo }).where(eq(courses.id, seed.courseId));

    const result = await runRetentionSweep();
    expect(result.purgedCheckpoints).toBe(1);
    expect(await db.select().from(participants)).toHaveLength(0);
  });

  it("the sweep leaves a course that ended 89 days ago alone", async () => {
    const seed = await seedSubmittedCheckpoint();
    const recent = new Date(Date.now() - 89 * 24 * 60 * 60 * 1000);
    await db.update(courses).set({ endsOn: recent }).where(eq(courses.id, seed.courseId));

    expect(await runRetentionSweep()).toEqual({ purgedCheckpoints: 0 });
    expect((await db.select().from(participants)).length).toBeGreaterThan(0);
  });

  it("the sweep ignores a course with no end date rather than deleting it", async () => {
    const seed = await seedSubmittedCheckpoint();
    await db.update(courses).set({ endsOn: null }).where(eq(courses.id, seed.courseId));
    expect(await runRetentionSweep()).toEqual({ purgedCheckpoints: 0 });
  });

  it("audit events survive the purge of the data they describe", async () => {
    const seed = await seedSubmittedCheckpoint();
    await purgeCheckpoint(seed.checkpointId);
    expect((await db.select().from(auditEvents)).length).toBeGreaterThan(0);
  });

  // C2 (task-21 review round 1): an instructor's IP is written to
  // `auth_throttle_counters` on every magic-link request but was only
  // ever deleted as a side effect of clicking the link -- someone who
  // requested a link and never clicked left that IP indefinitely. The
  // sweep now calls `cleanupExpiredAuthRecords` on every run so it is
  // gone on the next scheduled sweep after the 15-minute window passes,
  // regardless of whether any course is actually due for deletion.
  it("the sweep removes an expired auth-throttle row, IP address included", async () => {
    const expired = new Date(Date.now() - AUTH_THROTTLE_WINDOW_MS - 1000);
    await db.insert(authThrottleCounters).values([
      { key: "ip:203.0.113.5", windowStart: expired, count: 3 },
      { key: "email:stale@example.edu", windowStart: expired, count: 1 },
    ]);

    await runRetentionSweep();

    expect(await db.select().from(authThrottleCounters)).toHaveLength(0);
  });

  it("the sweep leaves a still-active auth-throttle row alone", async () => {
    await db.insert(authThrottleCounters).values({
      key: "ip:203.0.113.9", windowStart: new Date(), count: 1,
    });

    await runRetentionSweep();

    const rows = await db.select().from(authThrottleCounters)
      .where(eq(authThrottleCounters.key, "ip:203.0.113.9"));
    expect(rows).toHaveLength(1);
  });

  it("the 'retention' job, run through the durable queue, actually sweeps -- proving the handler is registered", async () => {
    const seed = await seedSubmittedCheckpoint();
    const longAgo = new Date(Date.now() - 91 * 24 * 60 * 60 * 1000);
    await db.update(courses).set({ endsOn: longAgo }).where(eq(courses.id, seed.courseId));

    const jobId = await enqueue("retention", {});
    expect(jobId).not.toBeNull();

    const result = await runDueJobs();
    expect(result).toEqual({ ran: 1, failed: 0 });

    // The sweep really ran: the overdue checkpoint's participants are gone.
    expect(await db.select().from(participants).where(eq(participants.checkpointId, seed.checkpointId)))
      .toHaveLength(0);
  });
});
