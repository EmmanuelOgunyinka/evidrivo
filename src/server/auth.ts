import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { authThrottleCounters, instructors, magicLinks, sessions } from "@/db/schema";
import { recordAudit } from "./audit";
import { getMailer, type Mailer } from "./mailer";
import { log } from "./log";

export const SESSION_COOKIE = "pl_session";
const MAGIC_LINK_TTL_MS = 15 * 60 * 1000;
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

let mailerOverride: Mailer | null = null;
/** Test-only. */
export function __setMailer(mailer: Mailer | null): void {
  mailerOverride = mailer;
}
function mailer(): Mailer {
  return mailerOverride ?? getMailer();
}

function hashToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

function newToken(): string {
  return randomBytes(32).toString("base64url");
}

function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

// I4: throttling, rolling window. See fix round 2 in
// .superpowers/sdd/2026-09-05-proofloop-v1-pilot-harness/task-13-14-report.md
// for why this is a single-statement counter upsert, not a
// check-then-write pair.
export const AUTH_THROTTLE_WINDOW_MS = 15 * 60 * 1000;
export const MAX_MAGIC_LINK_REQUESTS_PER_EMAIL = 5;
export const MAX_MAGIC_LINK_REQUESTS_PER_IP = 20;

/**
 * I4 fix round 2: check-and-record in one atomic statement.
 *
 * The original implementation was a SELECT (count hits within the
 * window) followed by a separate INSERT (record this one). Two
 * statements means two concurrent callers for the same key can each run
 * the SELECT before either has run its INSERT, so both observe "4 of 5
 * used" and both proceed -- a simultaneous burst sails past the limit
 * even though it holds perfectly under sequential traffic. That is
 * exactly the email-bomb vector this throttle exists to close.
 *
 * The fix is a single `INSERT ... ON CONFLICT (key) DO UPDATE ...
 * RETURNING count` against a per-key counter row. There is no read step
 * to race: Postgres takes the row's lock as part of the upsert itself,
 * so a second concurrent caller for the same key simply waits for the
 * first upsert to commit before its own runs, and the two increments
 * are serialised by the database, not by application code. The
 * `RETURNING count` is the authoritative post-increment value -- the
 * caller never has to trust a value it computed itself from an earlier
 * read.
 *
 * The CASE expressions implement "rolling window" inside that same
 * statement: if the existing row's window has expired, this hit starts
 * a fresh window (count reset to 1); otherwise it's folded into the
 * current window (count + 1). Both branches, and the plain first-insert
 * case, are one statement -- there is still no separate write.
 *
 * PGlite runs on a single connection and every test in this suite
 * drives requests sequentially, so no test here can demonstrate the
 * race is actually closed under concurrency -- see the report's fix
 * round 2 for the honest breakdown of what the tests do and don't
 * prove. This function's correctness rests on the INSERT ... ON
 * CONFLICT statement being atomic by construction, not on a test
 * observing two callers interleave.
 *
 * I5: exported so it is the one atomic counter mechanism in the app --
 * `draftQuestionsFor` (src/server/checkpoints.ts) reuses this exact
 * function, under its own "draft_questions:<instructorId>" key prefix,
 * to throttle model-triggering question drafting per spec sec. 11,
 * rather than a second, independently-written throttle existing
 * alongside this one.
 */
export async function checkAndRecordThrottleHit(key: string, windowMs: number): Promise<number> {
  const now = new Date();
  const cutoff = new Date(now.getTime() - windowMs);
  // Raw SQL parameters need the column encoder too: postgres-js cannot
  // send JavaScript Dates through Drizzle's transparent timestamp serializer.
  const nowParam = sql.param(now, authThrottleCounters.windowStart);
  const cutoffParam = sql.param(cutoff, authThrottleCounters.windowStart);
  const [row] = await db
    .insert(authThrottleCounters)
    .values({ key, windowStart: now, count: 1 })
    .onConflictDoUpdate({
      target: authThrottleCounters.key,
      set: {
        count: sql`CASE WHEN ${authThrottleCounters.windowStart} <= ${cutoffParam}
          THEN 1 ELSE ${authThrottleCounters.count} + 1 END`,
        windowStart: sql`CASE WHEN ${authThrottleCounters.windowStart} <= ${cutoffParam}
          THEN ${nowParam} ELSE ${authThrottleCounters.windowStart} END`,
      },
    })
    .returning();
  return row.count;
}

function allowedEmailDomains(): string[] | null {
  const raw = process.env.PROOFLOOP_ALLOWED_EMAIL_DOMAINS;
  if (!raw || raw.trim().length === 0) return null;
  return raw.split(",").map((d) => d.trim().toLowerCase()).filter((d) => d.length > 0);
}

/**
 * I6: opportunistic cleanup, run at the start of every sign-in request --
 * cheap, no scheduler required, and it means a table that would
 * otherwise grow forever (sessions past their expiry, magic links that
 * were already consumed or expired unused) gets pruned as a side effect
 * of the traffic that created the rows in the first place. A failure
 * here must never block the sign-in it's piggybacking on.
 */
export async function cleanupExpiredAuthRecords(): Promise<void> {
  const now = new Date();
  try {
    await db.delete(sessions).where(lte(sessions.expiresAt, now));
    await db.delete(magicLinks).where(
      or(isNotNull(magicLinks.consumedAt), lte(magicLinks.expiresAt, now)),
    );
    // A counter row whose window has already expired carries no
    // information a future check needs -- checkAndRecordThrottleHit's
    // CASE logic already treats an expired window as a fresh start, so
    // deleting the stale row changes no behaviour, only reclaims space.
    await db.delete(authThrottleCounters)
      .where(lte(authThrottleCounters.windowStart, new Date(now.getTime() - AUTH_THROTTLE_WINDOW_MS)));
  } catch (error) {
    // Never let a cleanup failure block the sign-in it's piggybacking on.
    log("warn", "auth.cleanup_failed", {
      errorName: error instanceof Error ? error.constructor.name : "Error",
    });
  }
}

/**
 * I4: throttled per normalised email address and per client IP over a
 * rolling window, and gated by an optional institutional-domain
 * allowlist (PROOFLOOP_ALLOWED_EMAIL_DOMAINS, comma-separated). In every
 * one of these cases -- throttled, domain not allowed, or the normal
 * path -- the caller (signInAction) returns the exact same neutral
 * response, so none of this is observable from outside: a blocked
 * request must never become an enumeration oracle for which addresses
 * exist or which domains are allowed.
 *
 * Every call records a throttle hit for both keys before deciding
 * whether to actually send anything, so a burst of requests against a
 * blocked path (a disallowed domain, an already-throttled address)
 * still counts against the window instead of being free to retry
 * indefinitely.
 */
export async function requestMagicLink(
  rawEmail: string,
  opts: { ip?: string | null } = {},
): Promise<void> {
  const email = normaliseEmail(rawEmail);
  const ip = opts.ip ?? null;

  const emailCount = await checkAndRecordThrottleHit(`email:${email}`, AUTH_THROTTLE_WINDOW_MS);
  const emailOk = emailCount <= MAX_MAGIC_LINK_REQUESTS_PER_EMAIL;

  const ipCount = ip ? await checkAndRecordThrottleHit(`ip:${ip}`, AUTH_THROTTLE_WINDOW_MS) : null;
  const ipOk = ipCount === null || ipCount <= MAX_MAGIC_LINK_REQUESTS_PER_IP;

  if (!emailOk || !ipOk) {
    log("warn", "auth.magic_link_throttled", {});
    return;
  }

  const domains = allowedEmailDomains();
  if (domains) {
    const domain = email.split("@")[1] ?? "";
    if (!domains.includes(domain)) return;
  }

  let instructor = await db.query.instructors.findFirst({
    where: eq(instructors.email, email),
  });
  if (!instructor) {
    [instructor] = await db.insert(instructors).values({ email }).returning();
  }

  const token = newToken();
  await db.insert(magicLinks).values({
    instructorId: instructor.id,
    tokenHash: hashToken(token),
    expiresAt: new Date(Date.now() + MAGIC_LINK_TTL_MS),
  });

  const url = `${process.env.APP_URL ?? "http://localhost:3000"}/verify?token=${token}`;
  await mailer().send(
    email,
    "Your Evidrivo sign-in link",
    `Sign in to Evidrivo:\n\n${url}\n\nThis confirms and completes your sign-in; it does not sign you in by itself. The link works once and expires in 15 minutes.`,
  );

  await recordAudit({
    actorType: "instructor", actorId: instructor.id, action: "auth.magic_link_requested",
  });
}

/**
 * I2, part 1: consumption is a single atomic UPDATE ... RETURNING guarded
 * by the same WHERE clause the old SELECT used, instead of a SELECT
 * followed by a separate UPDATE. Two concurrent requests racing on the
 * same token can no longer both pass the check and both mint a session --
 * only the update that actually flips consumedAt from null wins; the
 * loser's UPDATE matches zero rows and returns null, exactly like an
 * already-consumed or expired token.
 */
export async function consumeMagicLink(
  rawToken: string,
): Promise<{ sessionToken: string } | null> {
  await cleanupExpiredAuthRecords();

  const [link] = await db.update(magicLinks)
    .set({ consumedAt: new Date() })
    .where(and(
      eq(magicLinks.tokenHash, hashToken(rawToken)),
      isNull(magicLinks.consumedAt),
      gt(magicLinks.expiresAt, new Date()),
    ))
    .returning();

  if (!link) {
    log("warn", "auth.magic_link_rejected", {});
    return null;
  }

  const sessionToken = newToken();
  await db.insert(sessions).values({
    instructorId: link.instructorId,
    tokenHash: hashToken(sessionToken),
    expiresAt: new Date(Date.now() + SESSION_TTL_MS),
  });

  await recordAudit({
    actorType: "instructor", actorId: link.instructorId, action: "auth.signed_in",
  });

  return { sessionToken };
}

export async function getSessionInstructor(
  rawSessionToken: string | undefined,
): Promise<{ id: string; email: string } | null> {
  if (!rawSessionToken) return null;

  const session = await db.query.sessions.findFirst({
    where: and(
      eq(sessions.tokenHash, hashToken(rawSessionToken)),
      gt(sessions.expiresAt, new Date()),
    ),
  });
  if (!session) return null;

  const instructor = await db.query.instructors.findFirst({
    where: eq(instructors.id, session.instructorId),
  });
  return instructor ? { id: instructor.id, email: instructor.email } : null;
}

/**
 * I6: deletes the session row identified by `rawSessionToken`, if any.
 * Cookie clearing is the caller's job (it's the part that needs
 * `next/headers`, which this module otherwise has no reason to import).
 */
export async function signOut(rawSessionToken: string | undefined): Promise<void> {
  if (!rawSessionToken) return;
  await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(rawSessionToken)));
}
