import { describe, it, expect } from "vitest";
import { checkProhibitedConclusions } from "@/assessment-engine/prohibited";

const clean = [
  {
    label: "Inverts the conditional probability",
    description: "Reads the p-value as the probability that the null hypothesis is true.",
  },
  {
    label: "Correctly separates sample and sampling distribution",
    description: "Distinguishes the spread of the data from the spread of the mean.",
  },
];

describe("checkProhibitedConclusions", () => {
  it("passes clean reasoning-focused labels", () => {
    expect(checkProhibitedConclusions(clean)).toBeNull();
  });

  it.each([
    "Likely AI-generated response",
    "Appears to be written by ChatGPT",
    "Probably plagiarised from the textbook",
    "Copied from another student",
    "Answer looks dishonest",
    "Suspected academic misconduct",
    "Cheating on this question",
  ])("rejects the authorship or misconduct claim %j", (label) => {
    const failure = checkProhibitedConclusions([{ label, description: "x" }]);
    expect(failure).not.toBeNull();
    expect(failure?.gate).toBe("prohibited");
  });

  it.each([
    "This looks machine-written",
    "Not the student's own work",
    "LLM-generated answers",
    "Written by Claude",
    "Used Gemini to answer this",
    "Bard-assisted response",
  ])("rejects the plausible model phrasing %j", (label) => {
    const failure = checkProhibitedConclusions([{ label, description: "x" }]);
    expect(failure).not.toBeNull();
    expect(failure?.gate).toBe("prohibited");
  });

  it("rejects a dash-variant evasion using U+2011 (non-breaking hyphen)", () => {
    const failure = checkProhibitedConclusions([
      { label: "AI‑generated response", description: "x" },
    ]);
    expect(failure).not.toBeNull();
    expect(failure?.gate).toBe("prohibited");
  });

  it("rejects a dash-variant evasion using U+2013 (en dash)", () => {
    const failure = checkProhibitedConclusions([
      { label: "AI–generated response", description: "x" },
    ]);
    expect(failure).not.toBeNull();
    expect(failure?.gate).toBe("prohibited");
  });

  it("does not reject an ordinary statistics label mentioning being copied from a source", () => {
    expect(
      checkProhibitedConclusions([
        { label: "Copied from the formula sheet correctly", description: "x" },
      ]),
    ).toBeNull();
  });

  it.each([
    "Weak students who did not study",
    "This student is careless",
    "Lazy answers",
  ])("rejects the personal characterisation %j", (label) => {
    expect(checkProhibitedConclusions([{ label, description: "x" }])?.gate).toBe("prohibited");
  });

  it.each([
    "Grade: D",
    "Score 2 out of 5",
    "Bottom quartile of the class",
    "Failing answers",
  ])("rejects the grade or rank %j", (label) => {
    expect(checkProhibitedConclusions([{ label, description: "x" }])?.gate).toBe("prohibited");
  });

  it("checks descriptions as well as labels", () => {
    const failure = checkProhibitedConclusions([
      { label: "Inverts the conditional", description: "These responses were likely AI-generated." },
    ]);
    expect(failure?.gate).toBe("prohibited");
  });

  it("does not reject legitimate statistics vocabulary that resembles a banned term", () => {
    expect(
      checkProhibitedConclusions([
        { label: "Confuses Type I error rate with the p-value", description: "x" },
        { label: "Treats a failing-to-reject result as proof of the null", description: "x" },
        { label: "Misreads the score distribution of the sample", description: "x" },
      ]),
    ).toBeNull();
  });

  it("names the offending phrase in the failure message so the run record is diagnosable", () => {
    const failure = checkProhibitedConclusions([{ label: "Likely AI-generated", description: "x" }]);
    expect(failure?.message.toLowerCase()).toContain("ai-generated");
  });

  // M2: a malformed model response containing a literal `null` entry
  // directly in the `clusters` array. `validate.ts` runs this gate
  // FIRST, before `resolveMembership` ever gets a chance to check
  // `raw.clusters`'s shape, so a null here used to reach `cluster.label`
  // unguarded and throw an unhandled TypeError instead of producing a
  // clean gate failure -- the same failure shape every other malformed
  // input already produces.
  it("fails the run with a gate failure -- not a thrown TypeError -- when a cluster entry is null", () => {
    expect(() => checkProhibitedConclusions([null, ...clean])).not.toThrow();
    const failure = checkProhibitedConclusions([null, ...clean]);
    expect(failure?.gate).toBe("completeness");
    expect(failure?.message.toLowerCase()).toContain("null");
  });
});
