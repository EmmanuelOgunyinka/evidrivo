import { describe, it, expect } from "vitest";
import { FakeModelProvider } from "@/providers/fake";
import { RawClusterSetSchema } from "@/assessment-engine/policies/clustering";

describe("FakeModelProvider", () => {
  it("returns the scripted cluster set and records the call", async () => {
    const provider = new FakeModelProvider();
    provider.scriptClusters({
      clusters: [
        {
          label: "Inverts the conditional",
          description: "Reads P(data|H0) as P(H0|data).",
          members: [{ responseId: "r1", excerpt: "chance the null is true", confidence: 0.88 }],
        },
      ],
    });

    const result = await provider.clusterResponses({
      questionText: "Explain what the p-value tells you.",
      objectiveText: "Interpret a p-value conditionally.",
      responses: [{ id: "r1", text: "It is the chance the null is true." }],
    });

    expect(result.value.clusters[0].label).toBe("Inverts the conditional");
    expect(result.modelId).toBe("fake-model");
    expect(provider.calls).toHaveLength(1);
    expect(provider.calls[0].kind).toBe("cluster");
  });

  it("throws the scripted error so retry paths can be tested", async () => {
    const provider = new FakeModelProvider();
    provider.scriptError(new Error("provider timeout"));
    await expect(
      provider.clusterResponses({ questionText: "q", objectiveText: "o", responses: [] }),
    ).rejects.toThrow("provider timeout");
  });

  it("validates that the scripted shape matches the real output schema", () => {
    const parsed = RawClusterSetSchema.safeParse({
      clusters: [
        {
          label: "Inverts the conditional",
          description: "Reads the p-value as the probability the null is true.",
          members: [{ responseId: "r1", excerpt: "x", confidence: 0.5 }],
        },
      ],
    });
    expect(parsed.success).toBe(true);
  });

  it("throws a clear error instead of silently returning an empty cluster set when unscripted", async () => {
    const provider = new FakeModelProvider();
    await expect(
      provider.clusterResponses({ questionText: "q", objectiveText: "o", responses: [] }),
    ).rejects.toThrow(/scriptClusters/);
  });

  it("returns an empty cluster set only when scriptClusters({ clusters: [] }) was called explicitly", async () => {
    const provider = new FakeModelProvider();
    provider.scriptClusters({ clusters: [] });
    const result = await provider.clusterResponses({ questionText: "q", objectiveText: "o", responses: [] });
    expect(result.value.clusters).toEqual([]);
  });

  it("rejects a confidence outside 0..1 at the schema boundary", () => {
    const parsed = RawClusterSetSchema.safeParse({
      clusters: [
        { label: "a", description: "b", members: [{ responseId: "r1", excerpt: "x", confidence: 1.7 }] },
      ],
    });
    expect(parsed.success).toBe(false);
  });

  // Task 20: enableAutoClustering() is what makes a real running server
  // process (an E2E run, driven purely over HTTP with no in-process test
  // to call scriptClusters(...) before each analysis call) able to use
  // the fake provider at all. It must never change the default,
  // unscripted-throws behaviour the tests above depend on.
  describe("enableAutoClustering", () => {
    it("leaves the unscripted-throws behaviour unchanged when not enabled", async () => {
      const provider = new FakeModelProvider();
      await expect(
        provider.clusterResponses({
          questionText: "q", objectiveText: "o",
          responses: [{ id: "r1", text: "a real answer" }],
        }),
      ).rejects.toThrow(/scriptClusters/);
    });

    it("deterministically clusters every response but one, leaving exactly one unclustered", async () => {
      const provider = new FakeModelProvider();
      provider.enableAutoClustering();

      const result = await provider.clusterResponses({
        questionText: "q", objectiveText: "o",
        responses: [
          { id: "r1", text: "the sample mean estimates the population mean" },
          { id: "r2", text: "a p-value under 0.05 is statistically significant" },
          { id: "r3", text: "increasing sample size reduces standard error" },
        ],
      });

      const assignedIds = result.value.clusters.flatMap((c) => c.members.map((m) => m.responseId));
      expect(assignedIds).toHaveLength(2);
      expect(new Set(assignedIds).size).toBe(2);
      expect(["r1", "r2", "r3"].filter((id) => !assignedIds.includes(id))).toHaveLength(1);
    });

    it("produces excerpts that are always a verbatim prefix of the response's own text", async () => {
      const provider = new FakeModelProvider();
      provider.enableAutoClustering();

      const responses = [
        { id: "r1", text: "the sample mean estimates the population mean" },
        { id: "r2", text: "a p-value under 0.05 is statistically significant" },
      ];
      const result = await provider.clusterResponses({ questionText: "q", objectiveText: "o", responses });

      for (const cluster of result.value.clusters) {
        for (const member of cluster.members) {
          const source = responses.find((r) => r.id === member.responseId)!.text;
          expect(source.startsWith(member.excerpt)).toBe(true);
        }
      }
    });

    it("still prefers an explicit scriptClusters(...) value over auto-clustering", async () => {
      const provider = new FakeModelProvider();
      provider.enableAutoClustering();
      provider.scriptClusters({ clusters: [] });

      const result = await provider.clusterResponses({
        questionText: "q", objectiveText: "o",
        responses: [{ id: "r1", text: "a real answer" }],
      });
      expect(result.value.clusters).toEqual([]);
    });

    it("returns no clusters for an empty response set instead of throwing", async () => {
      const provider = new FakeModelProvider();
      provider.enableAutoClustering();
      const result = await provider.clusterResponses({ questionText: "q", objectiveText: "o", responses: [] });
      expect(result.value.clusters).toEqual([]);
    });
  });
});
