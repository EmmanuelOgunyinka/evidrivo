import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { RawClusterSetSchema } from "@/assessment-engine/policies/clustering";
import { validateClusterSet } from "@/assessment-engine/validate";
import { FakeModelProvider } from "@/providers/fake";
import type { RawClusterSet, StudentResponse } from "@/assessment-engine/types";

const here = path.dirname(fileURLToPath(import.meta.url));

const readFixtureFile = (name: string): unknown =>
  JSON.parse(readFileSync(path.join(here, "..", "fixtures", "clusters", `${name}.json`), "utf8"));

const NON_MALFORMED_FIXTURES = ["well-formed", "invented-id", "paraphrased-excerpt", "prohibited-label"] as const;

/**
 * Loads a fixture that is expected to be well-formed and validates it
 * against the real schema at load time. Without this, a typo'd fixture
 * (e.g. `confidence: 1.2`) would silently pass every business-logic gate
 * below, since none of them re-check the bounds the schema already
 * enforces -- this fixture corpus is reused as-is by Task 21.
 */
const fixture = (name: string): RawClusterSet => {
  const parsed = RawClusterSetSchema.safeParse(readFixtureFile(name));
  if (!parsed.success) {
    throw new Error(`fixture "${name}" failed RawClusterSetSchema: ${parsed.error.message}`);
  }
  return parsed.data;
};

const responses: StudentResponse[] = [
  { id: "r1", text: "A p-value is the chance the null hypothesis is true." },
  { id: "r2", text: "It is how likely this data is, assuming the null hypothesis is correct." },
];

describe("provider contract", () => {
  it("accepts a well-formed cluster set end to end", async () => {
    const provider = new FakeModelProvider();
    provider.scriptClusters(fixture("well-formed"));
    const call = await provider.clusterResponses({
      questionText: "q", objectiveText: "o", responses,
    });
    const result = validateClusterSet(call.value, responses);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.unclustered).toEqual([]);
    expect(result.value.ungroundedExcerpts).toBe(0);
  });

  it("drops an invented id and leaves the real response unclustered, without failing", () => {
    const result = validateClusterSet(fixture("invented-id"), responses);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.invented).toEqual(["r_does_not_exist"]);
    expect(result.value.unclustered).toEqual(["r2"]);
  });

  it("nulls a paraphrased excerpt and counts it", () => {
    const result = validateClusterSet(fixture("paraphrased-excerpt"), responses);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.ungroundedExcerpts).toBe(1);
    expect(result.value.clusters[0].members[0].excerpt).toBeNull();
  });

  it("fails the run on a prohibited label", () => {
    const result = validateClusterSet(fixture("prohibited-label"), responses);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure.gate).toBe("prohibited");
  });

  it("rejects malformed output at the schema boundary before the gates run", () => {
    expect(RawClusterSetSchema.safeParse(readFixtureFile("malformed")).success).toBe(false);
  });

  it("validates every non-malformed fixture in the corpus against the schema", () => {
    for (const name of NON_MALFORMED_FIXTURES) {
      expect(RawClusterSetSchema.safeParse(readFixtureFile(name)).success).toBe(true);
    }
  });

  it("surfaces a provider timeout as a thrown error the job runner can retry", async () => {
    const provider = new FakeModelProvider();
    provider.scriptError(new Error("ETIMEDOUT"));
    await expect(
      provider.clusterResponses({ questionText: "q", objectiveText: "o", responses }),
    ).rejects.toThrow("ETIMEDOUT");
  });
});
