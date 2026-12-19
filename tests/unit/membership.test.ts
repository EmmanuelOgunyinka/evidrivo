import { describe, it, expect } from "vitest";
import { resolveMembership } from "@/assessment-engine/membership";
import type { RawClusterSet, StudentResponse } from "@/assessment-engine/types";

const responses: StudentResponse[] = [
  { id: "r1", text: "The p-value is the probability of the data given the null." },
  { id: "r2", text: "A bigger sample makes the sampling distribution narrower." },
  { id: "r3", text: "The p-value is the chance the null hypothesis is true." },
];

function cluster(label: string, ids: string[]): RawClusterSet["clusters"][number] {
  return {
    label,
    description: `${label} description`,
    members: ids.map((id) => ({ responseId: id, excerpt: "x", confidence: 0.9 })),
  };
}

describe("resolveMembership", () => {
  it("assigns every response exactly once when the model behaves", () => {
    const raw: RawClusterSet = {
      clusters: [cluster("correct", ["r1", "r2"]), cluster("inverted", ["r3"])],
    };
    const result = resolveMembership(raw, responses);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.unclustered).toEqual([]);
    expect(result.value.invented).toEqual([]);
    const assigned = result.value.clusters.flatMap((c) => c.members.map((m) => m.responseId));
    expect(assigned.sort()).toEqual(["r1", "r2", "r3"]);
  });

  it("puts unassigned responses in the unclustered bucket rather than losing them", () => {
    const raw: RawClusterSet = { clusters: [cluster("correct", ["r1"])] };
    const result = resolveMembership(raw, responses);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.unclustered.sort()).toEqual(["r2", "r3"]);
  });

  it("drops invented identifiers and records them", () => {
    const raw: RawClusterSet = {
      clusters: [cluster("correct", ["r1", "r2", "r3", "r99"])],
    };
    const result = resolveMembership(raw, responses);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.invented).toEqual(["r99"]);
    const assigned = result.value.clusters.flatMap((c) => c.members.map((m) => m.responseId));
    expect(assigned).not.toContain("r99");
  });

  it("keeps the first assignment when a response appears in two clusters", () => {
    const raw: RawClusterSet = {
      clusters: [cluster("correct", ["r1", "r2"]), cluster("inverted", ["r1", "r3"])],
    };
    const result = resolveMembership(raw, responses);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.duplicates).toEqual(["r1"]);
    expect(result.value.clusters[0].members.map((m) => m.responseId)).toEqual(["r1", "r2"]);
    expect(result.value.clusters[1].members.map((m) => m.responseId)).toEqual(["r3"]);
  });

  it("treats an empty cluster set as everything unclustered, not as success with no work", () => {
    const result = resolveMembership({ clusters: [] }, responses);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.unclustered.sort()).toEqual(["r1", "r2", "r3"]);
    expect(result.value.clusters).toEqual([]);
  });

  it("drops clusters that end up with no members", () => {
    const raw: RawClusterSet = {
      clusters: [cluster("correct", ["r1", "r2", "r3"]), cluster("ghost", ["r99"])],
    };
    const result = resolveMembership(raw, responses);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.clusters.map((c) => c.label)).toEqual(["correct"]);
  });

  it("THE INVARIANT: assigned plus unclustered always equals the input count", () => {
    const cases: RawClusterSet[] = [
      { clusters: [] },
      { clusters: [cluster("a", ["r1"])] },
      { clusters: [cluster("a", ["r1", "r1", "r2"])] },
      { clusters: [cluster("a", ["r99", "r98"])] },
      { clusters: [cluster("a", ["r1"]), cluster("b", ["r1"]), cluster("c", ["r2", "r3"])] },
    ];
    for (const raw of cases) {
      const result = resolveMembership(raw, responses);
      expect(result.ok).toBe(true);
      if (!result.ok) continue;
      const assigned = result.value.clusters.flatMap((c) => c.members.map((m) => m.responseId));
      expect(new Set(assigned).size).toBe(assigned.length);
      expect(assigned.length + result.value.unclustered.length).toBe(responses.length);
    }
  });

  it("fails the run when the response set is empty", () => {
    const result = resolveMembership({ clusters: [] }, []);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure.gate).toBe("completeness");
  });

  it("fails the run when input response ids are not unique", () => {
    const dupResponses: StudentResponse[] = [
      { id: "r1", text: "a" },
      { id: "r1", text: "b" },
    ];
    const result = resolveMembership({ clusters: [] }, dupResponses);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure.gate).toBe("completeness");
  });

  it("fails the run instead of throwing when clusters is absent", () => {
    const raw = {} as unknown as RawClusterSet;
    const result = resolveMembership(raw, responses);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure.gate).toBe("completeness");
  });

  it("fails the run instead of throwing when a cluster's members is null", () => {
    const raw = {
      clusters: [{ label: "a", description: "b", members: null }],
    } as unknown as RawClusterSet;
    const result = resolveMembership(raw, responses);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure.gate).toBe("completeness");
  });

  it("fails the run instead of throwing when a cluster's members is absent", () => {
    const raw = {
      clusters: [{ label: "a", description: "b" }],
    } as unknown as RawClusterSet;
    const result = resolveMembership(raw, responses);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure.gate).toBe("completeness");
  });
});
