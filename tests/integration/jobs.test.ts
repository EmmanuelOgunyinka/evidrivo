import { randomUUID } from "node:crypto";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { db } from "@/db/client";
import { jobs } from "@/db/schema";
import { eq, sql } from "drizzle-orm";
import { enqueue, registerHandler, runDueJobs, __clearHandlers } from "@/server/jobs";
import { ProviderOutputError } from "@/providers/anthropic";

beforeEach(async () => {
  await db.delete(jobs);
  __clearHandlers();
});

describe("job runner", () => {
  it("runs a queued job and marks it succeeded", async () => {
    const seen: string[] = [];
    registerHandler("noop", async (payload: { id: string }) => { seen.push(payload.id); });
    await enqueue("noop", { id: "a" });

    const result = await runDueJobs();
    expect(result).toEqual({ ran: 1, failed: 0 });
    expect(seen).toEqual(["a"]);

    const [row] = await db.select().from(jobs);
    expect(row.state).toBe("succeeded");
  });

  it("refuses a duplicate idempotency key instead of enqueuing twice", async () => {
    registerHandler("noop", async () => {});
    const first = await enqueue("noop", { id: "a" }, { idempotencyKey: "k1" });
    const second = await enqueue("noop", { id: "a" }, { idempotencyKey: "k1" });
    expect(first).not.toBeNull();
    expect(second).toBeNull();
    expect(await db.select().from(jobs)).toHaveLength(1);
  });

  it("backs a failing job off and retries it, without losing the error", async () => {
    let attempts = 0;
    registerHandler("flaky", async () => {
      attempts += 1;
      if (attempts < 2) throw new Error("provider timeout");
    });
    const id = await enqueue("flaky", {});

    const first = await runDueJobs();
    expect(first).toEqual({ ran: 0, failed: 1 });

    const [afterFail] = await db.select().from(jobs).where(eq(jobs.id, id!));
    expect(afterFail.state).toBe("queued");
    expect(afterFail.attempts).toBe(1);
    // last_error is a classification, not the message -- see the
    // dedicated "classification, never prose" tests below for why.
    expect(afterFail.lastError).toBe("Error(retryable=true,stopReason=none)");
    expect(afterFail.lastError).not.toContain("provider timeout");
    expect(afterFail.runAfter.getTime()).toBeGreaterThan(Date.now());

    await db.update(jobs).set({ runAfter: new Date(0) }).where(eq(jobs.id, id!));
    const second = await runDueJobs();
    expect(second).toEqual({ ran: 1, failed: 0 });
  });

  it("gives up after maxAttempts and marks the job failed", async () => {
    registerHandler("always-fails", async () => { throw new Error("nope"); });
    const id = await enqueue("always-fails", {});
    await db.update(jobs).set({ maxAttempts: 2 }).where(eq(jobs.id, id!));

    for (let i = 0; i < 2; i += 1) {
      await runDueJobs();
      await db.update(jobs).set({ runAfter: new Date(0) }).where(eq(jobs.id, id!));
    }

    const [row] = await db.select().from(jobs).where(eq(jobs.id, id!));
    expect(row.state).toBe("failed");
  });

  it("does not run a job whose runAfter is in the future", async () => {
    registerHandler("later", async () => { throw new Error("should not run"); });
    await enqueue("later", {}, { runAfter: new Date(Date.now() + 60_000) });
    expect(await runDueJobs()).toEqual({ ran: 0, failed: 0 });
  });

  it("fails a job immediately, without consuming retry budget, when the error is marked non-retryable", async () => {
    class NonRetryableError extends Error {
      readonly retryable = false as const;
    }
    let attempts = 0;
    registerHandler("bad-output", async () => {
      attempts += 1;
      throw new NonRetryableError("schema validation failed");
    });
    const id = await enqueue("bad-output", {});

    const result = await runDueJobs();
    expect(result).toEqual({ ran: 0, failed: 1 });
    expect(attempts).toBe(1);

    const [row] = await db.select().from(jobs).where(eq(jobs.id, id!));
    expect(row.state).toBe("failed");
    // last_error is a classification, not the message.
    expect(row.lastError).toBe("NonRetryableError(retryable=false,stopReason=none)");
    expect(row.lastError).not.toContain("schema validation failed");

    // Confirm it is not merely coincidentally failed via maxAttempts: a
    // second sweep must not invoke the handler again.
    await db.update(jobs).set({ runAfter: new Date(0) }).where(eq(jobs.id, id!));
    const second = await runDueJobs();
    expect(second).toEqual({ ran: 0, failed: 0 });
    expect(attempts).toBe(1);
  });

  // Round 3: `sanitizeLastError` no longer scans the message for anything.
  // A prior implementation stripped quoted spans out of the message and
  // stored the remainder, but a character-level scanner cannot be made
  // safe for arbitrary free text -- an escaped quote (`\"`) inside a
  // quoted span reads as a real closing quote, ending the span early and
  // letting the plaintext after it through verbatim; unquoted prose was
  // never covered by the approach at all. `last_error` now stores only a
  // classification (class name, retryable, stopReason) built from
  // `classifyError`, which never reads `error.message`.
  it("stores only a classification for a ProviderOutputError, never the quoted, escaped, or unquoted student text in its message", async () => {
    const studentSentence = "the answer is clearly wrong and every reviewer who reads this sentence should be able to tell that the conditional has been inverted";
    const message =
      `provider returned no valid structured output for cluster analysis (stop_reason: max_tokens): ` +
      `Unexpected token in JSON while parsing near "chance the null hypothesis is \\"true\\" after all" -- ${studentSentence}`;

    registerHandler("provider-shaped", async () => {
      throw new ProviderOutputError(message, { stopReason: "max_tokens" });
    });
    const id = await enqueue("provider-shaped", {});
    await runDueJobs();

    const [row] = await db.select().from(jobs).where(eq(jobs.id, id!));
    expect(row.lastError).toBe("ProviderOutputError(retryable=false,stopReason=max_tokens)");
    expect(row.lastError).not.toContain("chance the null hypothesis");
    expect(row.lastError).not.toContain("true");
    expect(row.lastError).not.toContain(studentSentence);
    expect(row.lastError).not.toContain("answer is clearly wrong");
  });

  it("stores only a classification for a plain Error with a prose message, never the message text", async () => {
    registerHandler("leaky", async () => {
      throw new Error(
        "malformed JSON near \"chance the null hypothesis is true\" -- the answer is clearly wrong",
      );
    });
    const id = await enqueue("leaky", {});
    await runDueJobs();

    const [row] = await db.select().from(jobs).where(eq(jobs.id, id!));
    expect(row.lastError).toBe("Error(retryable=true,stopReason=none)");
    expect(row.lastError).not.toContain("chance the null hypothesis is true");
    expect(row.lastError).not.toContain("answer is clearly wrong");
  });

  it("still produces a sensible classification for a thrown value with no useful structure", async () => {
    registerHandler("bare-throw", async () => {
      throw "the answer is clearly wrong";
    });
    const id = await enqueue("bare-throw", {});
    await runDueJobs();

    const [row] = await db.select().from(jobs).where(eq(jobs.id, id!));
    expect(row.lastError).toBe("UnknownError(retryable=true,stopReason=none)");
    expect(row.lastError).not.toBeNull();
    expect(row.lastError).not.toBe("");
    expect(row.lastError).not.toContain("answer is clearly wrong");
  });

  it("reclaims a job abandoned in 'running' past its lease window and retries it", async () => {
    const id = await enqueue("noop", { id: "a" });
    // Simulate a worker that claimed the job (the attempts increment
    // landed) and then died -- process kill, redeploy, a timed-out
    // serverless invocation -- before writing any terminal state. The
    // lease (stored in `runAfter` while a job is `running`) is already in
    // the past.
    await db.update(jobs).set({
      state: "running",
      attempts: 1,
      runAfter: new Date(Date.now() - 1000),
    }).where(eq(jobs.id, id!));

    const seen: string[] = [];
    registerHandler("noop", async (payload: { id: string }) => { seen.push(payload.id); });

    const result = await runDueJobs();
    expect(result).toEqual({ ran: 1, failed: 0 });
    expect(seen).toEqual(["a"]);

    const [row] = await db.select().from(jobs).where(eq(jobs.id, id!));
    expect(row.state).toBe("succeeded");
    expect(row.attempts).toBe(2);
  });

  it("fails a reclaimed job once maxAttempts is exhausted rather than reclaiming it forever", async () => {
    const id = await enqueue("noop", { id: "a" });
    await db.update(jobs).set({
      state: "running",
      attempts: 5,
      maxAttempts: 5,
      runAfter: new Date(Date.now() - 1000),
    }).where(eq(jobs.id, id!));

    registerHandler("noop", async () => { throw new Error("still broken"); });

    const result = await runDueJobs();
    expect(result).toEqual({ ran: 0, failed: 1 });

    const [row] = await db.select().from(jobs).where(eq(jobs.id, id!));
    expect(row.state).toBe("failed");
    expect(row.attempts).toBe(6);
  });

  it("does not reclaim a 'running' job whose lease has not expired yet", async () => {
    const id = await enqueue("noop", { id: "a" });
    await db.update(jobs).set({
      state: "running",
      attempts: 1,
      runAfter: new Date(Date.now() + 60_000),
    }).where(eq(jobs.id, id!));

    registerHandler("noop", async () => { throw new Error("should not run"); });

    expect(await runDueJobs()).toEqual({ ran: 0, failed: 0 });

    const [row] = await db.select().from(jobs).where(eq(jobs.id, id!));
    expect(row.state).toBe("running");
    expect(row.attempts).toBe(1);
  });

  // F2: without a fencing token, a worker whose handler outlives the
  // 5-minute lease gets reclaimed by a concurrent sweep -- which issues a
  // second, billed model call for the same work -- and then the original
  // worker's own terminal write, landing after the reclaim, silently
  // stamps over whatever the newer worker already recorded.
  //
  // The handler below plays the role of that concurrent sweep itself: it
  // reaches into the row mid-flight and performs exactly the writes a
  // real second claim-and-succeed would (a fresh lease token, an
  // `attempts` bump, then a terminal `succeeded`), simulating the lease
  // having been reclaimed and finished by another worker while this
  // handler was still running. When the original `runDueJobs` call then
  // tries to write ITS OWN terminal state using the token it claimed
  // with, that token no longer matches the row, so the guarded update
  // must affect zero rows, must not be counted as `ran`, and must leave
  // the newer worker's `succeeded` row untouched.
  it("does not let a superseded worker overwrite a job a newer worker already reclaimed and completed", async () => {
    const id = await enqueue("slow", { id: "a" });

    registerHandler("slow", async () => {
      await db.update(jobs).set({
        attempts: sql`${jobs.attempts} + 1`,
        leaseToken: randomUUID(),
        runAfter: new Date(Date.now() + 5 * 60 * 1000),
      }).where(eq(jobs.id, id!));
      await db.update(jobs).set({ state: "succeeded", lastError: null }).where(eq(jobs.id, id!));
    });

    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const result = await runDueJobs();
    // Read the recorded calls BEFORE restoring: `mockRestore()` also clears
    // `mock.calls` (it does everything `mockReset()` does), so restoring
    // first would silently empty the very log this assertion needs.
    const lines = logSpy.mock.calls.map((call) => JSON.parse(call[0] as string));
    logSpy.mockRestore();

    // The original worker's write never landed, so this sweep recorded
    // neither a success nor a failure of its own.
    expect(result).toEqual({ ran: 0, failed: 0 });

    const [row] = await db.select().from(jobs).where(eq(jobs.id, id!));
    expect(row.state).toBe("succeeded");
    expect(row.attempts).toBe(2);

    const leaseLost = lines.find((line) => line.event === "job.lease_lost");
    expect(leaseLost).toBeDefined();
    expect(leaseLost.jobId).toBe(id);
    expect(leaseLost.kind).toBe("slow");
  });
});
