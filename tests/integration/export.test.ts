import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { consentEvents, instructors, participants } from "@/db/schema";
import { instructorCsv, researchCsv, researchRows } from "@/server/export";
import { seedSubmittedCheckpoint } from "../helpers/seed";

beforeEach(async () => { await db.delete(instructors); });

describe("exports", () => {
  it("the instructor CSV lists every participant by pseudonym and no name", async () => {
    const seed = await seedSubmittedCheckpoint();
    const csv = await instructorCsv(seed.instructorId, seed.checkpointId);
    const header = csv.split("\n")[0];
    expect(header).toContain("participant_label");
    expect(header).not.toMatch(/name|email/i);
    for (const p of seed.participants) expect(csv).toContain(p.label);
  });

  it("THE CONSENT GATE: a participant without research consent never appears in researchRows", async () => {
    const seed = await seedSubmittedCheckpoint();
    // Everyone consented instructionally; only the first consented to research.
    await db.delete(consentEvents);
    for (const [index, p] of seed.participants.entries()) {
      await db.insert(consentEvents).values({
        participantId: p.id, consentVersion: "v1",
        instructionalConsent: true, researchConsent: index === 0, declined: false,
      });
    }

    const rows = await researchRows(seed.instructorId, seed.checkpointId);
    const included = new Set(rows.map((r) => r.participantId));
    expect(included.has(seed.participants[0].id)).toBe(true);
    for (const p of seed.participants.slice(1)) {
      expect(included.has(p.id)).toBe(false);
    }
  });

  it("THE CONSENT GATE: the research CSV contains no non-consenting participant's data", async () => {
    const seed = await seedSubmittedCheckpoint();
    await db.delete(consentEvents);
    for (const [index, p] of seed.participants.entries()) {
      await db.insert(consentEvents).values({
        participantId: p.id, consentVersion: "v1",
        instructionalConsent: true, researchConsent: index === 0, declined: false,
      });
    }

    const csv = await researchCsv(seed.instructorId, seed.checkpointId);
    for (const p of seed.participants.slice(1)) {
      expect(csv).not.toContain(p.id);
      expect(csv).not.toContain(p.label);
    }
  });

  it("THE CONSENT GATE: consent-yes then consent-no (a reload before submitting) excludes the participant from researchRows and researchCsv", async () => {
    const seed = await seedSubmittedCheckpoint();
    const target = seed.participants[0];
    await db.delete(consentEvents);
    await db.insert(consentEvents).values({
      participantId: target.id, consentVersion: "v1",
      instructionalConsent: true, researchConsent: true, declined: false,
      recordedAt: new Date(Date.now() - 60_000),
    });
    // The reload: same participant, agrees again, but this time leaves
    // research unticked. This is their final, binding answer.
    await db.insert(consentEvents).values({
      participantId: target.id, consentVersion: "v1",
      instructionalConsent: true, researchConsent: false, declined: false,
      recordedAt: new Date(),
    });

    const rows = await researchRows(seed.instructorId, seed.checkpointId);
    expect(rows.some((r) => r.participantId === target.id)).toBe(false);

    const csv = await researchCsv(seed.instructorId, seed.checkpointId);
    expect(csv).not.toContain(target.id);
    expect(csv).not.toContain(target.label);
  });

  it("THE CONSENT GATE: consent-no then consent-yes (a reload before submitting) includes the participant -- latest wins in both directions", async () => {
    const seed = await seedSubmittedCheckpoint();
    const target = seed.participants[0];
    await db.delete(consentEvents);
    await db.insert(consentEvents).values({
      participantId: target.id, consentVersion: "v1",
      instructionalConsent: true, researchConsent: false, declined: false,
      recordedAt: new Date(Date.now() - 60_000),
    });
    await db.insert(consentEvents).values({
      participantId: target.id, consentVersion: "v1",
      instructionalConsent: true, researchConsent: true, declined: false,
      recordedAt: new Date(),
    });

    const rows = await researchRows(seed.instructorId, seed.checkpointId);
    expect(rows.some((r) => r.participantId === target.id)).toBe(true);
  });

  it("THE CONSENT GATE: two identical yes rows produce exactly one appearance, not a duplicate", async () => {
    const seed = await seedSubmittedCheckpoint();
    const target = seed.participants[0];
    await db.delete(consentEvents);
    await db.insert(consentEvents).values({
      participantId: target.id, consentVersion: "v1",
      instructionalConsent: true, researchConsent: true, declined: false,
      recordedAt: new Date(Date.now() - 60_000),
    });
    await db.insert(consentEvents).values({
      participantId: target.id, consentVersion: "v1",
      instructionalConsent: true, researchConsent: true, declined: false,
      recordedAt: new Date(),
    });

    const rows = await researchRows(seed.instructorId, seed.checkpointId);
    const matches = rows.filter((r) => r.participantId === target.id);
    expect(matches).toHaveLength(1);
  });

  it("a participant with no consent row at all is excluded from research output", async () => {
    const seed = await seedSubmittedCheckpoint();
    await db.delete(consentEvents);
    const rows = await researchRows(seed.instructorId, seed.checkpointId);
    expect(rows).toHaveLength(0);
  });

  it("the research export omits the participant label so it cannot be rejoined to the roster", async () => {
    const seed = await seedSubmittedCheckpoint();
    await db.delete(consentEvents);
    await db.insert(consentEvents).values({
      participantId: seed.participants[0].id, consentVersion: "v1",
      instructionalConsent: true, researchConsent: true, declined: false,
    });
    const csv = await researchCsv(seed.instructorId, seed.checkpointId);
    expect(csv.split("\n")[0]).not.toContain("participant_label");
  });

  it("refuses cross-instructor export", async () => {
    const seed = await seedSubmittedCheckpoint();
    const [stranger] = await db.insert(instructors).values({ email: "s@example.edu" }).returning();
    await expect(instructorCsv(stranger.id, seed.checkpointId)).rejects.toThrow(/not found/i);
    await expect(researchCsv(stranger.id, seed.checkpointId)).rejects.toThrow(/not found/i);
  });

  it("escapes commas, quotes, and newlines in response text", async () => {
    const seed = await seedSubmittedCheckpoint({
      responseTexts: ['He said "p < .05", then stopped.\nNew line here.'],
    });
    const csv = await instructorCsv(seed.instructorId, seed.checkpointId);
    expect(csv).toContain('"He said ""p < .05"", then stopped.');
    const [row] = await db.select().from(participants).where(eq(participants.id, seed.participants[0].id));
    expect(row.label).toBeDefined();
  });

  // I4: CSV formula injection. A response beginning with `=`, `+`, `-`,
  // `@`, a tab, or a CR is read as a formula (not literal text) by Excel
  // and Google Sheets when this file is opened -- `response_text` is
  // entirely student-controlled and both CSVs are meant to be opened in
  // exactly those tools.
  it("neutralises a formula-triggering leading character in response text", async () => {
    const seed = await seedSubmittedCheckpoint({
      responseTexts: ['=HYPERLINK("https://evil.example", "click me")'],
    });
    const csv = await instructorCsv(seed.instructorId, seed.checkpointId);
    // The cell must never open with a bare `=` -- every spreadsheet
    // application that opens this file would otherwise evaluate it as a
    // formula rather than showing the student's literal text.
    expect(csv).not.toMatch(/(^|,)=HYPERLINK/);
    // The mitigation (a leading single quote) still leaves the original
    // text recoverable, just forced into text mode. The field as a whole
    // is CSV-quoted (it contains a comma and quotes), which doubles its
    // internal `"` characters -- that's ordinary CSV escaping, layered on
    // top of the leading `'` the formula-injection guard adds.
    expect(csv).toContain('\'=HYPERLINK(');
    expect(csv).toContain('"\'=HYPERLINK(""https://evil.example""');

    const research = await seedSubmittedCheckpoint({
      responseTexts: ["+1+1", "-cmd|' /C calc'!A0", "@SUM(1+1)"],
    });
    await db.insert(consentEvents).values(
      research.participants.map((p) => ({
        participantId: p.id, consentVersion: "v1",
        instructionalConsent: true, researchConsent: true, declined: false,
      })),
    );
    const researchOut = await researchCsv(research.instructorId, research.checkpointId);
    for (const trigger of ["+1+1", "-cmd", "@SUM"]) {
      expect(researchOut).not.toMatch(new RegExp(`(^|,)${trigger.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "m"));
    }
  });
});
