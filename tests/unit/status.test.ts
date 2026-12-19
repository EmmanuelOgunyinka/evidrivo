import { describe, it, expect } from "vitest";
import {
  deriveEvidenceStatus, type EvidenceStatus, type StatusInput,
} from "@/assessment-engine/status";

const base: StatusInput = {
  runFailed: false,
  isUnclustered: false,
  clusterState: "confirmed",
  confirmedStatus: "sufficient",
  memberConfidence: 0.9,
  confidenceFloor: 0.6,
  instructorOverride: null,
};

describe("deriveEvidenceStatus", () => {
  it("returns the confirmed cluster status in the happy path", () => {
    expect(deriveEvidenceStatus(base)).toBe("sufficient");
  });

  it("returns review_required when the run failed", () => {
    expect(deriveEvidenceStatus({ ...base, runFailed: true })).toBe("review_required");
  });

  it("returns review_required for an unclustered response", () => {
    expect(deriveEvidenceStatus({ ...base, isUnclustered: true })).toBe("review_required");
  });

  it("returns review_required for an unreviewed cluster", () => {
    expect(deriveEvidenceStatus({ ...base, clusterState: "unreviewed" })).toBe("review_required");
  });

  it("returns review_required for a rejected cluster", () => {
    expect(deriveEvidenceStatus({ ...base, clusterState: "rejected" })).toBe("review_required");
  });

  it("returns review_required below the confidence floor even in a confirmed cluster", () => {
    expect(deriveEvidenceStatus({ ...base, memberConfidence: 0.4 })).toBe("review_required");
  });

  it("treats confidence exactly at the floor as acceptable", () => {
    expect(deriveEvidenceStatus({ ...base, memberConfidence: 0.6 })).toBe("sufficient");
  });

  it("returns review_required when a cluster is confirmed with no status chosen", () => {
    expect(deriveEvidenceStatus({ ...base, confirmedStatus: null })).toBe("review_required");
  });

  it("an instructor override beats every other rule, including a failed run", () => {
    expect(
      deriveEvidenceStatus({
        ...base,
        runFailed: true,
        isUnclustered: true,
        clusterState: "rejected",
        confirmedStatus: null,
        memberConfidence: 0,
        instructorOverride: "insufficient",
      }),
    ).toBe("insufficient");
  });

  it("an instructor can override to review_required", () => {
    expect(deriveEvidenceStatus({ ...base, instructorOverride: "review_required" }))
      .toBe("review_required");
  });

  it("falls through to review_required when instructorOverride is undefined", () => {
    expect(
      deriveEvidenceStatus({
        ...base,
        instructorOverride: undefined as unknown as EvidenceStatus | null,
        clusterState: "unreviewed",
      }),
    ).toBe("review_required");
  });

  it("falls through to review_required when instructorOverride is an invalid string", () => {
    expect(
      deriveEvidenceStatus({
        ...base,
        instructorOverride: "definitely_not_a_status" as unknown as EvidenceStatus,
        clusterState: "unreviewed",
      }),
    ).toBe("review_required");
  });

  it("never returns sufficient without a human confirmation somewhere", () => {
    const withoutHuman: StatusInput[] = [
      { ...base, clusterState: "unreviewed", confirmedStatus: null },
      { ...base, clusterState: "rejected", confirmedStatus: null },
      { ...base, isUnclustered: true, confirmedStatus: null },
      { ...base, runFailed: true, confirmedStatus: null },
    ];
    for (const input of withoutHuman) {
      expect(deriveEvidenceStatus(input)).toBe("review_required");
    }
  });
});
