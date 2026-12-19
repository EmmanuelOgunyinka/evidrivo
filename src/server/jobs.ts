import { randomUUID } from "node:crypto";
import { and, eq, inArray, lte, or, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { jobs } from "@/db/schema";
import { log } from "./log";

// Registered handlers each narrow this to their own payload shape (see
// analysis.ts); `unknown` here would make every registration a
// contravariance error.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Handler = (payload: any) => Promise<void>;
const handlers = new Map<string, Handler>();

export function registerHandler(kind: string, handler: Handler): void {
  handlers.set(kind, handler);
}

/** Test-only. */
export function __clearHandlers(): void {
  handlers.clear();
}

export async function enqueue(
  kind: string,
  payload: Record<string, unknown>,
  opts: { idempotencyKey?: string; runAfter?: Date } = {},
): Promise<string | null> {
  const rows = await db
    .insert(jobs)
    .values({
      kind,
      payload,
      idempotencyKey: opts.idempotencyKey ?? null,
      runAfter: opts.runAfter ?? new Date(),
    })
    .onConflictDoNothing({ target: jobs.idempotencyKey })
    .returning();

  return rows[0]?.id ?? null;
}

function backoffMs(attempts: number): number {
  return Math.min(2 ** attempts * 1000, 5 * 60 * 1000);
}

/**
 * How long a claimed job may sit in `running` before another sweep is
 * allowed to reclaim it. Protects against a worker that claims a job (the
 * `attempts` increment lands) and then dies -- process kill, redeploy, a
 * serverless invocation timing out -- before it writes a terminal state.
 * Without this, that job sits in `running` forever: no retry, no `failed`
 * row, no log line, and an attempt already spent.
 */
const LEASE_MS = 5 * 60 * 1000;

/**
 * A deterministic failure -- e.g. `ProviderOutputError` from
 * `src/providers/anthropic.ts` -- carries `retryable: false`. Reissuing the
 * identical job would fail identically every time, so it must not consume
 * the job's retry budget via the normal backoff-and-requeue path: mark it
 * failed on the first attempt instead.
 */
function isNonRetryable(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "retryable" in error &&
    (error as { retryable: unknown }).retryable === false
  );
}

/**
 * Reduces any thrown value to the classification that is safe to log or
 * store: a class name, a retry flag, and (when the error carries one, as
 * `ProviderOutputError` does) a `stopReason`. Deliberately excludes the
 * error's own `message` -- that message can and does carry a quoted
 * snippet of raw model output (which itself can carry verbatim student
 * excerpts embedded by the grounding gate), and that must never reach a
 * log line or an indefinitely-retained column.
 */
export function classifyError(error: unknown): {
  errorName: string;
  retryable: boolean;
  stopReason: string | null;
} {
  const errorName = error instanceof Error ? error.constructor.name : "UnknownError";
  const stopReason =
    typeof error === "object" && error !== null && "stopReason" in error
      ? ((error as { stopReason: unknown }).stopReason as string | null) ?? null
      : null;
  return { errorName, retryable: !isNonRetryable(error), stopReason };
}

/**
 * `jobs.last_error` is not covered by the Task 19 retention purge (unlike
 * `analysis_runs.failureMessage`, which sits inside it), so anything
 * written here persists indefinitely.
 *
 * Earlier versions tried to make the raw error message safe to store by
 * scanning it for quoted spans and redacting those (see fix rounds 1-2).
 * Three attempts at that -- ordering the redaction before truncation,
 * treating an unterminated quote as open-to-end-of-string -- still left a
 * gap: a *backslash-escaped* quote inside a quoted span (`\"`) reads as a
 * real closing quote to a naive scanner, so the span ends early and
 * whatever plaintext follows it is copied through verbatim. And an
 * escape-aware parser would still miss student prose that was never
 * quoted in the first place -- there is no delimiter to scan for.
 *
 * A character-level parser cannot be made safe for arbitrary free text.
 * So this stores no text at all: only the error's classification --
 * class name, whether it's retryable, and a `stopReason` when the error
 * carries one (as `ProviderOutputError` does). Every field here comes
 * from `classifyError`, which is itself bounded to enum-shaped values
 * and never touches `error.message`. Nothing is lost diagnostically: the
 * same failure's full message reaches `analysis_runs.failureMessage`
 * (inside the Task 19 retention purge) and a log line carrying this same
 * classification through the allowlist redactor in `log.ts`.
 */
function sanitizeLastError(error: unknown): string {
  const { errorName, retryable, stopReason } = classifyError(error);
  return `${errorName}(retryable=${retryable},stopReason=${stopReason ?? "none"})`;
}

export async function runDueJobs(limit = 10): Promise<{ ran: number; failed: number }> {
  const now = new Date();
  const due = await db
    .select()
    .from(jobs)
    .where(
      or(
        and(eq(jobs.state, "queued"), lte(jobs.runAfter, now)),
        // A job whose lease has expired -- claimed, then abandoned by a
        // worker that never wrote a terminal state -- is due again too.
        and(eq(jobs.state, "running"), lte(jobs.runAfter, now)),
      ),
    )
    .limit(limit);

  let ran = 0;
  let failed = 0;

  for (const job of due) {
    const wasStuck = job.state === "running";

    // Claim it. If another worker already moved it (or its lease hasn't
    // actually expired after all), skip. Reclaiming a stuck job goes
    // through this exact same path as claiming a fresh one, including the
    // `attempts` increment, so it still respects `maxAttempts`. A fresh
    // fencing token is minted on every claim -- fresh or reclaim -- so a
    // reclaim always invalidates whichever worker held the job before it,
    // even though nothing here can forcibly stop that worker's in-flight
    // handler.
    const token = randomUUID();
    const claimed = await db
      .update(jobs)
      .set({
        state: "running",
        attempts: sql`${jobs.attempts} + 1`,
        runAfter: new Date(Date.now() + LEASE_MS),
        leaseToken: token,
      })
      .where(and(
        eq(jobs.id, job.id),
        inArray(jobs.state, ["queued", "running"]),
        lte(jobs.runAfter, now),
      ))
      .returning();
    if (claimed.length === 0) continue;

    const { attempts, maxAttempts } = claimed[0];

    if (wasStuck) {
      log("warn", "job.reclaimed", { jobId: job.id, kind: job.kind, attempts });
    }

    /**
     * Writes a terminal (or requeue) state, but only if `token` still
     * matches the row's current lease token. A no-op reclaim (this same
     * worker still holds the lease) writes normally; a reclaim by another
     * sweep has already overwritten the token, so this affects zero rows
     * and the caller must not count the write as having happened -- doing
     * so risks stamping `succeeded`/`failed` over a state a newer worker
     * already produced, or double-issuing a billed retry.
     */
    async function guardedUpdate(values: Partial<typeof jobs.$inferInsert>): Promise<boolean> {
      const rows = await db
        .update(jobs)
        .set(values)
        .where(and(eq(jobs.id, job.id), eq(jobs.leaseToken, token)))
        .returning();
      if (rows.length === 0) {
        log("warn", "job.lease_lost", { jobId: job.id, kind: job.kind });
        return false;
      }
      return true;
    }

    const handler = handlers.get(job.kind);

    if (!handler) {
      if (await guardedUpdate({ state: "failed", lastError: `no handler registered for kind ${job.kind}` })) {
        failed += 1;
      }
      continue;
    }

    try {
      await handler(job.payload);
      if (await guardedUpdate({ state: "succeeded", lastError: null })) {
        ran += 1;
        log("info", "job.succeeded", { jobId: job.id, kind: job.kind, attempts });
      }
    } catch (error) {
      const nonRetryable = isNonRetryable(error);
      const exhausted = nonRetryable || attempts >= maxAttempts;
      const wrote = await guardedUpdate({
        state: exhausted ? "failed" : "queued",
        lastError: sanitizeLastError(error),
        ...(exhausted ? {} : { runAfter: new Date(Date.now() + backoffMs(attempts)) }),
      });
      if (wrote) {
        failed += 1;
        const { errorName, stopReason } = classifyError(error);
        log("error", "job.failed", {
          jobId: job.id, kind: job.kind, attempts, exhausted, nonRetryable, errorName, stopReason,
        });
      }
    }
  }

  return { ran, failed };
}
