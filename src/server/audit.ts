import { db } from "@/db/client";
import { auditEvents } from "@/db/schema";

/**
 * The transaction-callback parameter type `db.transaction(async (tx) =>
 * ...)` passes in -- pulled out generically (as `src/server/review.ts`'s
 * `withLockedRun` does) rather than named per-driver, since the
 * postgres-js and PGlite branches of `db`'s union type each have their
 * own distinct transaction type.
 */
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Every action `recordAudit` is actually called with, anywhere in the
 * codebase. `action` feeds a `text` column, and `src/server/log.ts`'s
 * redactor trusts an "action"-keyed string to be an enum-shaped value with
 * no free text in it -- a plain `string` type here would let a future
 * caller pass a free-text description under that trusted key with nothing
 * to stop it. Extend this union as later tasks add actions; never widen it
 * back to `string`.
 */
export type AuditAction =
  | "analysis.gate_failed"
  | "auth.magic_link_requested"
  | "auth.signed_in"
  | "course.created"
  | "checkpoint.created"
  | "question.approved"
  | "checkpoint.published"
  | "checkpoint.closed"
  | "participant_links.generated"
  | "run.reviewed"
  | "status.overridden"
  | "status.carried_forward"
  | "export.instructor"
  | "export.research"
  | "retention.checkpoint_purged"
  | "retention.participant_purged";

/**
 * `tx` is an optional second parameter, not a separate function: every
 * existing call site (there are many, none inside an open transaction)
 * keeps working unchanged, while a caller that must commit its audit
 * write atomically with the mutation it describes -- `purgeParticipant`
 * and `purgeCheckpoint` in `src/server/retention.ts` -- can pass its own
 * `tx` through instead.
 *
 * Passing `tx` here matters specifically because PGlite has a single
 * connection: calling the module-level `db` (which would open its own
 * connection/transaction) from inside an already-open `db.transaction`
 * callback self-deadlocks instead of erroring, hanging the whole test
 * run rather than failing one test. Never call plain `db` for the audit
 * write from inside a transaction -- always thread `tx` through.
 */
export async function recordAudit(input: {
  actorType: "instructor" | "participant" | "system";
  actorId?: string | null;
  action: AuditAction;
  subjectType?: string;
  subjectId?: string;
  metadata?: Record<string, unknown>;
}, tx?: Tx): Promise<void> {
  const executor = tx ?? db;
  await executor.insert(auditEvents).values({
    actorType: input.actorType,
    actorId: input.actorId ?? null,
    action: input.action,
    subjectType: input.subjectType ?? null,
    subjectId: input.subjectId ?? null,
    // Never put free text here. Ids, counts, and enum values only.
    metadata: input.metadata ?? null,
  });
}
