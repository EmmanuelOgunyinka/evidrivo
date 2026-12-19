import { describe, it, expect } from "vitest";
import { validateClusterSet } from "@/assessment-engine/validate";
import type { RawClusterSet, StudentResponse } from "@/assessment-engine/types";

const responses: StudentResponse[] = [
  { id: "r1", text: "The p-value is the probability of the data given the null." },
  { id: "r2", text: "A bigger sample makes the sampling distribution narrower." },
];

describe("validateClusterSet", () => {
  it("returns validated clusters when everything is clean", () => {
    const raw: RawClusterSet = {
      clusters: [
        {
          label: "Correct interpretation",
          description: "Reads the p-value conditionally.",
          members: [{ responseId: "r1", excerpt: "probability of the data given the null", confidence: 0.9 }],
        },
        {
          label: "Correct about sample size",
          description: "Links n to the spread of the mean.",
          members: [{ responseId: "r2", excerpt: "sampling distribution narrower", confidence: 0.8 }],
        },
      ],
    };
    const result = validateClusterSet(raw, responses);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.ungroundedExcerpts).toBe(0);
    expect(result.value.clusters[0].members[0].excerpt).toBe("probability of the data given the null");
  });

  it("nulls an ungrounded excerpt and counts it, without failing the run", () => {
    const raw: RawClusterSet = {
      clusters: [
        {
          label: "Correct interpretation",
          description: "Reads it conditionally.",
          members: [
            { responseId: "r1", excerpt: "the student basically understood it", confidence: 0.9 },
            { responseId: "r2", excerpt: "sampling distribution narrower", confidence: 0.8 },
          ],
        },
      ],
    };
    const result = validateClusterSet(raw, responses);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.ungroundedExcerpts).toBe(1);
    expect(result.value.clusters[0].members[0].excerpt).toBeNull();
    expect(result.value.clusters[0].members[1].excerpt).not.toBeNull();
  });

  it("fails the whole run on a prohibited conclusion, before doing membership work", () => {
    const result = validateClusterSet(
      { clusters: [{ label: "Likely AI-generated", description: "x", members: [] }] },
      [], // empty response set: completeness would fail first under the wrong order
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure.gate).toBe("prohibited");
  });

  it("fails the run on a completeness violation", () => {
    const result = validateClusterSet({ clusters: [] }, []);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure.gate).toBe("completeness");
  });
});
