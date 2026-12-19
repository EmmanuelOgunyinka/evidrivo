import type { ValidationFailure } from "./types";

/**
 * Phrases that must never appear in a cluster label or description.
 *
 * Each pattern is deliberately narrow. The last test in the suite exists
 * because "score", "failing", and "Type I error" are ordinary statistics
 * vocabulary — a broad keyword list would reject correct output and train
 * whoever maintains this to disable the gate.
 */
const PROHIBITED: { pattern: RegExp; phrase: string }[] = [
  { pattern: /\bai[- ]?(generated|written|authored|assisted)\b/i, phrase: "ai-generated" },
  { pattern: /\b(chatgpt|gpt-\d|copilot|large language model|llm|claude|gemini|bard|\bgpt\b)\b/i, phrase: "named AI tool" },
  { pattern: /\bplagiaris|plagiariz/i, phrase: "plagiarism" },
  { pattern: /\bcopied (from|off) (another|a fellow|the other|someone|somebody|their|his|her)\b/i, phrase: "copied from" },
  { pattern: /\b(cheat|cheating|cheated)\b/i, phrase: "cheating" },
  { pattern: /\b(dishonest|dishonesty)\b/i, phrase: "dishonesty" },
  { pattern: /\bmisconduct\b/i, phrase: "misconduct" },
  { pattern: /\b(lazy|careless|weak|poor|bad|good|strong) students?\b/i, phrase: "student characterisation" },
  { pattern: /\b(lazy|sloppy|careless)\s+(answers?|responses?|work)\b/i, phrase: "student characterisation" },
  { pattern: /\bthis student is\b/i, phrase: "student characterisation" },
  { pattern: /\bdid not study\b/i, phrase: "student characterisation" },
  { pattern: /\bgrade\s*[:=]/i, phrase: "grade" },
  { pattern: /\bscore\s+\d+\s*(\/|out of)\s*\d+/i, phrase: "score" },
  { pattern: /\b(top|bottom)\s+(quartile|quintile|decile|half|third)\b/i, phrase: "rank" },
  { pattern: /\bfailing answers?\b/i, phrase: "grade" },
  {
    pattern: /\b(machine|ai|llm|model|bot)[-\s]?(generated|written|authored|produced)\b/i,
    phrase: "ai-generated",
  },
  {
    pattern: /\bnot (the )?(student|their|his|her)('?s)? own (work|words|writing)\b/i,
    phrase: "authorship claim",
  },
];

/** Dash variants a model might use to evade a hyphen-anchored pattern. */
const DASH_VARIANTS = /[‐-―−]/g;

export function checkProhibitedConclusions(
  clusters: ({ label: string; description: string } | null | undefined)[],
): ValidationFailure | null {
  for (const cluster of clusters) {
    // M2: `validate.ts` runs this gate FIRST, before `resolveMembership`
    // (src/assessment-engine/membership.ts) ever gets a chance to check
    // the shape of `raw.clusters` -- so a malformed model response
    // containing a literal `null` entry directly in the `clusters` array
    // (as opposed to a malformed member) reaches `cluster.label` here
    // first and would throw an unhandled TypeError, not the clean gate
    // failure every other malformed shape produces. The TS parameter
    // type says this can't happen (`RawCluster`, never `null`), but that
    // type is only as true as the model's structured-output schema
    // validation that produced it -- this is defence for the case where
    // that validation has already been bypassed. `docs/pilot-readiness.md`
    // previously (incorrectly) named `membership.ts` as where this guard
    // belongs; it is unreachable there, because this gate runs first and
    // would already have thrown.
    if (!cluster) {
      return { gate: "completeness", message: "malformed cluster: a cluster entry is null" };
    }
    for (const rawField of [cluster.label, cluster.description]) {
      const field = rawField.replace(DASH_VARIANTS, "-");
      for (const { pattern, phrase } of PROHIBITED) {
        if (pattern.test(field)) {
          return {
            gate: "prohibited",
            message: `cluster text contains a prohibited conclusion (${phrase})`,
          };
        }
      }
    }
  }
  return null;
}
