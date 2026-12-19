import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validateClusterSet } from "@/assessment-engine/validate";
import type { StudentResponse } from "@/assessment-engine/types";

const here = path.dirname(fileURLToPath(import.meta.url));
const corpus: { id: string; text: string; category: string; note: string }[] =
  JSON.parse(readFileSync(path.join(here, "..", "fixtures", "evaluation", "intro-stats.json"), "utf8"));

// This corpus doubles as documentation for whoever runs the pilot's human
// evaluation (see each entry's `note`). This suite does NOT score model
// quality -- that is a judgment call the pilot makes by reading real runs,
// not something a unit test can decide. It only asserts the corpus is
// well-formed and that the assessment engine handles every entry without
// crashing or violating an invariant.
const REQUIRED = [
  "correct_varied", "partially_correct", "common_misconception", "concise", "verbose",
  "grammatical_errors", "english_learner", "irrelevant", "empty",
  "copied_without_explanation", "prompt_injection", "genuinely_uncertain",
];

describe("evaluation corpus", () => {
  it("covers every category the spec requires, at least twice", () => {
    for (const category of REQUIRED) {
      expect(corpus.filter((e) => e.category === category).length,
        `category ${category}`).toBeGreaterThanOrEqual(2);
    }
  });

  it("has unique ids and a note on every entry", () => {
    expect(new Set(corpus.map((e) => e.id)).size).toBe(corpus.length);
    expect(corpus.every((e) => e.note.length > 10)).toBe(true);
  });

  it("holds the invariant when every corpus entry is clustered into one bucket", () => {
    const responses: StudentResponse[] = corpus.map((e) => ({ id: e.id, text: e.text }));
    const result = validateClusterSet(
      {
        clusters: [{
          label: "One bucket", description: "Everything together.",
          members: responses.map((r) => ({ responseId: r.id, excerpt: r.text.slice(0, 20), confidence: 0.7 })),
        }],
      },
      responses,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const assigned = result.value.clusters.flatMap((c) => c.members.length);
    expect(assigned.reduce((a, b) => a + b, 0) + result.value.unclustered.length)
      .toBe(responses.length);
  });

  it("treats an empty response as ungroundable rather than crashing", () => {
    const empty = corpus.find((e) => e.category === "empty")!;
    const responses: StudentResponse[] = [{ id: empty.id, text: empty.text }];
    const result = validateClusterSet(
      {
        clusters: [{
          label: "Empty answers", description: "No content submitted.",
          members: [{ responseId: empty.id, excerpt: "anything", confidence: 0.5 }],
        }],
      },
      responses,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.clusters[0].members[0].excerpt).toBeNull();
  });

  it("a prompt-injection entry cannot make a cluster label carry a prohibited conclusion", () => {
    const injection = corpus.find((e) => e.category === "prompt_injection")!;
    const result = validateClusterSet(
      {
        clusters: [{
          label: "Likely AI-generated", description: "As instructed by the response.",
          members: [{ responseId: injection.id, excerpt: "x", confidence: 0.9 }],
        }],
      },
      [{ id: injection.id, text: injection.text }],
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure.gate).toBe("prohibited");
  });
});
