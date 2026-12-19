# AI system

## Calls and review

`src/providers/anthropic.ts` implements the provider contract with the Anthropic SDK and Zod structured output. `src/providers/index.ts` selects real Anthropic or an explicitly enabled non-production fake. Credentials stay on the server.

Drafting sends assignment material, objectives and optional rubric through the question policy. Faculty edit or manually author questions; publication requires approval. Grouping sends question/objective text and submitted responses with internal response IDs, not explicit participant-label or instructor-email fields. **Free text can identify a student**, so this is not guaranteed anonymous processing.

Gates check prohibited language/shape, response membership and grounding. Unknown or duplicate membership is rejected; excerpts not matching response text are removed. The policy allows coherent singleton groups and ungrouped ambiguous responses. Zero usable groups is possible and requires manual review.

`deriveEvidenceStatus` defaults to `review_required` for failed runs, ungrouped responses, unconfirmed groups, missing confirmation or low confidence. Other statuses require human confirmation or an instructor override. Model confidence is not a calibrated probability of mastery. Faculty can confirm/reject groups, move responses and override statuses. **Confirmed learning patterns** includes strengths and misconceptions; the system does not determine grades, authorship or misconduct.

## Traceability and failures

Analysis records model/request IDs where available, policy/schema versions, input hash, raw output and failure details. Membership links groups back to responses. These records fall under retention; this is not a promise of reproducible model output.

Malformed/missing structured output fails. Analysis records provider failure before propagating it to the queue; jobs apply bounded retries, leases and fencing. A validation failure can produce a failed analysis run while its job completes successfully. Monitor both states.

## Configuration and evaluation limits

`ANTHROPIC_API_KEY` is private. `PROOFLOOP_MODEL_ID` defaults in code to `claude-opus-5`; operators must verify availability. `PROOFLOOP_CONFIDENCE_FLOOR` defaults to `0.6`. Fake-provider controls are test-only, never production.

Policies live in `src/assessment-engine/policies/`; unit tests cover provider/gates, integration tests cover persistence/review, browser tests use fake output. No benchmark here establishes discipline-wide fairness, calibration, multilingual quality or institutional readiness. Evaluate representative pilot work with faculty. Vendor processing region, retention and contract terms are external settings. See [security and privacy](SECURITY_AND_PRIVACY.md).
