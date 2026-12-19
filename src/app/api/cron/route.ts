import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db/client";
import { jobs as jobsTable } from "@/db/schema";
import { enqueue, runDueJobs } from "@/server/jobs";
// Job handlers register as an import side effect. Without these imports,
// tree-shaking (or simply forgetting to import a handler's module from
// anywhere reachable at runtime) can silently leave "analysis" or
// "retention" jobs with no registered handler -- runDueJobs would then
// mark every such job failed with "no handler registered for kind ..."
// instead of ever running it. Importing both modules here, explicitly,
// is what guarantees registration cannot be missed.
import "@/server/analysis";
import "@/server/retention";

/**
 * The single scheduled entry point: enqueues the retention sweep as a
 * durable "retention" job (idempotency-keyed per invocation date so a
 * retried or overlapping cron trigger on the same day doesn't queue it
 * twice), then runs every due job -- retention included -- through the
 * same bounded-retry path `runDueJobs` already gives "analysis" jobs,
 * rather than calling `runRetentionSweep()` directly and bypassing that
 * queue entirely. Requires a bearer token matching `CRON_SECRET` (see
 * .env.example) -- this route has no other authentication, and it can
 * permanently delete data, so a missing or wrong token must refuse
 * rather than run.
 */
export async function GET(request: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  const authHeader = request.headers.get("authorization");

  if (!secret || authHeader !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const today = new Date().toISOString().slice(0, 10);
  const idempotencyKey = `retention-${today}`;
  await enqueue("retention", {}, { idempotencyKey });

  const jobs = await runDueJobs();

  // Surfaces today's retention job's own terminal state directly in the
  // response, not just the aggregate ran/failed counts -- an operator (or
  // tests/e2e/journey.spec.ts, which has no other way to independently
  // confirm the retention sweep specifically succeeded when this route
  // runs against a file-backed PGlite database with no separate,
  // externally-reachable connection) can see it without a second
  // database connection of their own.
  const [retentionJob] = await db
    .select({ state: jobsTable.state })
    .from(jobsTable)
    .where(eq(jobsTable.idempotencyKey, idempotencyKey));

  return NextResponse.json({
    jobs,
    retention: { idempotencyKey, state: retentionJob?.state ?? null },
  });
}
