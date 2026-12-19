import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { authThrottleCounters, instructors, magicLinks, sessions } from "@/db/schema";
import {
  requestMagicLink, consumeMagicLink, getSessionInstructor, signOut, __setMailer,
  MAX_MAGIC_LINK_REQUESTS_PER_EMAIL, MAX_MAGIC_LINK_REQUESTS_PER_IP, AUTH_THROTTLE_WINDOW_MS,
} from "@/server/auth";

const sent: { to: string; body: string }[] = [];

beforeEach(async () => {
  sent.length = 0;
  await db.delete(instructors);
  // The throttle table has no foreign key to instructors, so it isn't
  // cleared by cascading the delete above -- every test starts with a
  // clean rolling window, or MAX_MAGIC_LINK_REQUESTS_PER_EMAIL would be
  // exhausted partway through this file (several tests request a link
  // for the same address).
  await db.delete(authThrottleCounters);
  __setMailer({ async send(to, _subject, body) { sent.push({ to, body }); } });
});

function tokenFromEmail(): string {
  const match = sent[0].body.match(/verify\?token=([A-Za-z0-9_-]+)/);
  if (!match) throw new Error("no token in email body");
  return match[1];
}

describe("magic-link auth", () => {
  it("creates the instructor on first request and emails a link", async () => {
    await requestMagicLink("faculty@example.edu");
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe("faculty@example.edu");
    const found = await db.query.instructors.findFirst({
      where: eq(instructors.email, "faculty@example.edu"),
    });
    expect(found).toBeDefined();
  });

  it("stores only a hash of the token, never the token itself", async () => {
    await requestMagicLink("faculty@example.edu");
    const raw = tokenFromEmail();
    const [row] = await db.select().from(magicLinks);
    expect(row.tokenHash).not.toBe(raw);
    expect(row.tokenHash).toHaveLength(64);
  });

  it("exchanges a valid token for a session", async () => {
    await requestMagicLink("faculty@example.edu");
    const result = await consumeMagicLink(tokenFromEmail());
    expect(result).not.toBeNull();
    const instructor = await getSessionInstructor(result!.sessionToken);
    expect(instructor?.email).toBe("faculty@example.edu");
  });

  it("refuses to reuse a consumed token", async () => {
    await requestMagicLink("faculty@example.edu");
    const raw = tokenFromEmail();
    expect(await consumeMagicLink(raw)).not.toBeNull();
    expect(await consumeMagicLink(raw)).toBeNull();
  });

  it("refuses an expired token", async () => {
    await requestMagicLink("faculty@example.edu");
    const raw = tokenFromEmail();
    await db.update(magicLinks).set({ expiresAt: new Date(Date.now() - 1000) });
    expect(await consumeMagicLink(raw)).toBeNull();
  });

  it("refuses an unknown token", async () => {
    expect(await consumeMagicLink("not-a-real-token")).toBeNull();
  });

  it("returns null for a missing or unknown session token", async () => {
    expect(await getSessionInstructor(undefined)).toBeNull();
    expect(await getSessionInstructor("bogus")).toBeNull();
  });

  it("normalises the email so casing does not create two accounts", async () => {
    await requestMagicLink("Faculty@Example.edu");
    await requestMagicLink("faculty@example.edu");
    expect(await db.select().from(instructors)).toHaveLength(1);
  });

  // I2: consumption is a single atomic UPDATE ... RETURNING guarded by
  // the same WHERE a plain SELECT used to use, so two requests racing on
  // the same token cannot both pass a check and both mint a session --
  // exactly one UPDATE actually flips consumedAt from null.
  it("lets only one of two concurrent redemptions of the same token succeed", async () => {
    await requestMagicLink("faculty@example.edu");
    const raw = tokenFromEmail();

    const [first, second] = await Promise.all([consumeMagicLink(raw), consumeMagicLink(raw)]);
    const results = [first, second];
    expect(results.filter((r) => r !== null)).toHaveLength(1);

    const rows = await db.select().from(sessions);
    expect(rows).toHaveLength(1);
  });

  it("signs out by deleting the session row", async () => {
    await requestMagicLink("faculty@example.edu");
    const result = await consumeMagicLink(tokenFromEmail());
    expect(await getSessionInstructor(result!.sessionToken)).not.toBeNull();

    await signOut(result!.sessionToken);

    expect(await getSessionInstructor(result!.sessionToken)).toBeNull();
    expect(await db.select().from(sessions)).toHaveLength(0);
  });
});

describe("magic-link request throttling and domain allowlist (I4)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("stops sending after too many requests for the same email address", async () => {
    for (let i = 0; i < MAX_MAGIC_LINK_REQUESTS_PER_EMAIL + 2; i++) {
      await requestMagicLink("hammered@example.edu");
    }
    expect(sent).toHaveLength(MAX_MAGIC_LINK_REQUESTS_PER_EMAIL);
  });

  it("stops sending after too many requests from the same IP, across different addresses", async () => {
    for (let i = 0; i < MAX_MAGIC_LINK_REQUESTS_PER_IP + 2; i++) {
      await requestMagicLink(`student${i}@example.edu`, { ip: "203.0.113.7" });
    }
    expect(sent).toHaveLength(MAX_MAGIC_LINK_REQUESTS_PER_IP);
  });

  it("throttling returns no error -- the caller sees the same neutral outcome either way", async () => {
    for (let i = 0; i < MAX_MAGIC_LINK_REQUESTS_PER_EMAIL; i++) {
      await requestMagicLink("neutral@example.edu");
    }
    await expect(requestMagicLink("neutral@example.edu")).resolves.toBeUndefined();
  });

  it("does not gate sign-in when no domain allowlist is configured", async () => {
    await requestMagicLink("anyone@wherever.example");
    expect(sent).toHaveLength(1);
  });

  it("sends no email and creates no instructor for a domain outside the allowlist", async () => {
    vi.stubEnv("PROOFLOOP_ALLOWED_EMAIL_DOMAINS", "example.edu, other.edu");

    await requestMagicLink("student@not-allowed.example");

    expect(sent).toHaveLength(0);
    expect(await db.query.instructors.findFirst({
      where: eq(instructors.email, "student@not-allowed.example"),
    })).toBeUndefined();
  });

  it("still sends for a domain on the allowlist", async () => {
    vi.stubEnv("PROOFLOOP_ALLOWED_EMAIL_DOMAINS", "example.edu");

    await requestMagicLink("student@example.edu");

    expect(sent).toHaveLength(1);
  });

  // Fix round 2 (atomic check-and-record): these two tests prove the
  // properties a single-connection, sequential test suite actually can
  // prove -- that the rolling window resets, and that the "email:" and
  // "ip:" key namespaces never share a budget. Neither this file nor any
  // other in this suite can demonstrate the race the fix closes
  // (concurrent callers for the same key both observing "under the
  // limit" before either records its hit): PGlite has one connection,
  // so two calls can never actually interleave here. That property
  // rests on the INSERT ... ON CONFLICT ... RETURNING statement being
  // atomic by construction -- see checkAndRecordThrottleHit's doc
  // comment in src/server/auth.ts and the report's fix round 2.
  it("resets the count once the rolling window has elapsed", async () => {
    for (let i = 0; i < MAX_MAGIC_LINK_REQUESTS_PER_EMAIL; i++) {
      await requestMagicLink("resets@example.edu");
    }
    expect(sent).toHaveLength(MAX_MAGIC_LINK_REQUESTS_PER_EMAIL);

    // Simulate the window having elapsed by backdating the counter row
    // directly, the same technique the pre-existing "refuses an expired
    // token" test uses for magicLinks.expiresAt.
    await db.update(authThrottleCounters)
      .set({ windowStart: new Date(Date.now() - AUTH_THROTTLE_WINDOW_MS - 1000) })
      .where(eq(authThrottleCounters.key, "email:resets@example.edu"));

    await requestMagicLink("resets@example.edu");
    expect(sent).toHaveLength(MAX_MAGIC_LINK_REQUESTS_PER_EMAIL + 1);
  });

  it("keeps the email and IP throttle counters independent", async () => {
    // Exhaust the per-email limit for one address from a fixed IP...
    for (let i = 0; i < MAX_MAGIC_LINK_REQUESTS_PER_EMAIL; i++) {
      await requestMagicLink("exhausted@example.edu", { ip: "203.0.113.9" });
    }
    sent.length = 0;

    // ...a different address from that very same IP still gets through,
    // proving the exhausted "email:exhausted@example.edu" row never
    // shared a counter with, or drained the budget of, "ip:203.0.113.9".
    await requestMagicLink("someone-else@example.edu", { ip: "203.0.113.9" });
    expect(sent).toHaveLength(1);
  });
});
