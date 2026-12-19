import { describe, it, expect } from "vitest";
import { groundExcerpt, normalizeForGrounding } from "@/assessment-engine/grounding";

const response =
  "The p-value is the probability of seeing data this extreme " +
  "if the null hypothesis were true.  It is not the probability the null is true.";

describe("groundExcerpt", () => {
  it("accepts an exact substring", () => {
    expect(groundExcerpt("probability of seeing data this extreme", response))
      .toBe("probability of seeing data this extreme");
  });

  it("accepts an excerpt differing only in internal whitespace", () => {
    expect(groundExcerpt("true. It is not the probability", response)).not.toBeNull();
  });

  it("accepts an excerpt differing only in curly vs straight quotes", () => {
    const quoted = 'She wrote "the null is true" in her answer.';
    expect(groundExcerpt("“the null is true”", quoted)).not.toBeNull();
  });

  it("accepts an excerpt differing only in dash style", () => {
    const dashed = "The mean — not the median — is what shifts.";
    expect(groundExcerpt("The mean - not the median - is what shifts.", dashed)).not.toBeNull();
  });

  it("rejects a paraphrase", () => {
    expect(groundExcerpt("the p-value measures how surprising the data is", response)).toBeNull();
  });

  it("rejects an excerpt with a word silently changed", () => {
    expect(groundExcerpt("probability of seeing data this unusual", response)).toBeNull();
  });

  it("rejects an empty excerpt", () => {
    expect(groundExcerpt("", response)).toBeNull();
    expect(groundExcerpt("   ", response)).toBeNull();
  });

  it("rejects an excerpt longer than the response", () => {
    expect(groundExcerpt(response + " and more", response)).toBeNull();
  });

  it("is case sensitive, because changed capitalisation changes a quotation", () => {
    expect(groundExcerpt("THE P-VALUE IS THE PROBABILITY", response)).toBeNull();
  });

  it("normalizes NFC so composed and decomposed accents match", () => {
    const composed = "The naïve estimator is biased.";
    const decomposed = "nai\u0308ve estimator";
    expect(groundExcerpt(decomposed, composed)).not.toBeNull();
  });

  it("collapses non-breaking spaces to ordinary spaces", () => {
    expect(normalizeForGrounding("a b")).toBe("a b");
  });
});
