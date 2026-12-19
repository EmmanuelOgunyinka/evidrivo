import { describe, it, expect, beforeEach } from "vitest";
import { db } from "@/db/client";
import { consentEvents, instructors } from "@/db/schema";
import { latestConsentFor, latestConsentSubquery } from "@/server/consent";
import { researchRows } from "@/server/export";
import { seedSubmittedCheckpoint } from "../helpers/seed";

beforeEach(async () => { await db.delete(instructors); });

/**
 * M1: "latest consent wins" used to be implemented twice -- an
 * `ORDER BY recorded_at DESC LIMIT 1` in `src/server/participants.ts`
 * and a `DISTINCT ON` subquery in `src/server/export.ts` -- neither with
 * a tiebreaker for two rows sharing an identical `recordedAt`. Both now
 * go through `src/server/consent.ts`'s single implementation.
 */
describe("consent precedence (M1)", () => {
  it("resolves the single most recent consent decision for a participant", async () => {
    const seed = await seedSubmittedCheckpoint();
    const target = seed.participants[0];
    await db.delete(consentEvents);
    await db.insert(consentEvents).values([
      {
        participantId: target.id, consentVersion: "v1",
        instructionalConsent: true, researchConsent: false, declined: false,
        recordedAt: new Date(Date.now() - 60_000),
      },
      {
        participantId: target.id, consentVersion: "v1",
        instructionalConsent: true, researchConsent: true, declined: false,
        recordedAt: new Date(),
      },
    ]);

    const resolved = await latestConsentFor(target.id);
    expect(resolved?.researchConsent).toBe(true);
  });

  it("a participant with no consent row resolves to null, not a thrown error", async () => {
    const seed = await seedSubmittedCheckpoint();
    await db.delete(consentEvents);
    expect(await latestConsentFor(seed.participants[0].id)).toBeNull();
  });

  // The tiebreaker: two rows sharing an identical `recordedAt` must
  // resolve the same way every time, never by whichever order Postgres
  // happens to hand rows back in. Deliberately inserts the row with the
  // LOWER id first, so a naive implementation relying on physical
  // insertion order (rather than the explicit `desc(id)` tiebreak) would
  // pick the wrong one.
  it("breaks a tie on identical recordedAt deterministically by id, not insertion order", async () => {
    const seed = await seedSubmittedCheckpoint();
    const target = seed.participants[0];
    await db.delete(consentEvents);
    const tie = new Date();
    const lowerId = "00000000-0000-0000-0000-000000000001";
    const higherId = "00000000-0000-0000-0000-000000000002";

    await db.insert(consentEvents).values([
      {
        id: lowerId, participantId: target.id, consentVersion: "v1",
        instructionalConsent: false, researchConsent: false, declined: true,
        recordedAt: tie,
      },
      {
        id: higherId, participantId: target.id, consentVersion: "v1",
        instructionalConsent: true, researchConsent: true, declined: false,
        recordedAt: tie,
      },
    ]);

    const first = await latestConsentFor(target.id);
    const second = await latestConsentFor(target.id);
    // Deterministic: repeated calls against the same, unchanged rows
    // never disagree with each other.
    expect(first).toEqual(second);
    // And specifically: the higher id wins, matching the `desc(id)`
    // tiebreak `src/server/consent.ts` documents.
    expect(first?.researchConsent).toBe(true);
    expect(first?.instructionalConsent).toBe(true);
  });

  // The two call shapes (single-participant lookup vs. the batch subquery
  // export.ts joins against) must agree on the exact same tie -- they now
  // share one implementation, so this is a structural guarantee, not a
  // coincidence.
  it("the single-participant lookup and the batch export subquery agree on a tied recordedAt", async () => {
    const seed = await seedSubmittedCheckpoint();
    const target = seed.participants[0];
    await db.delete(consentEvents);
    const tie = new Date();
    await db.insert(consentEvents).values([
      {
        id: "00000000-0000-0000-0000-000000000001", participantId: target.id, consentVersion: "v1",
        instructionalConsent: true, researchConsent: false, declined: false, recordedAt: tie,
      },
      {
        id: "00000000-0000-0000-0000-000000000002", participantId: target.id, consentVersion: "v1",
        instructionalConsent: true, researchConsent: true, declined: false, recordedAt: tie,
      },
    ]);
    // Every other participant needs a definite (non-tied) decision so the
    // batch query below returns predictably for them too.
    for (const p of seed.participants.slice(1)) {
      await db.insert(consentEvents).values({
        participantId: p.id, consentVersion: "v1",
        instructionalConsent: true, researchConsent: false, declined: false,
      });
    }

    const single = await latestConsentFor(target.id);
    const rows = await researchRows(seed.instructorId, seed.checkpointId);
    const includedInBatch = rows.some((r) => r.participantId === target.id);

    expect(includedInBatch).toBe(single?.researchConsent === true);
  });

  it("latestConsentSubquery can be built fresh more than once without colliding", () => {
    expect(() => {
      latestConsentSubquery();
      latestConsentSubquery();
    }).not.toThrow();
  });
});
