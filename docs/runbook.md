# Evidrivo operations runbook

The maintained operations guide is [Deployment and operations](DEPLOYMENT.md). It documents production variables, standalone Docker startup, migration coordination, scheduled jobs, irreversible retention, monitoring and rollback.

For developers, use [Getting started](GETTING_STARTED.md) and [Testing](TESTING.md). For model gates and failure states, use [AI system](AI_SYSTEM.md).

## Operator-only service paths

`researchCsv` in `src/server/export.ts` is an operator service with current-consent filtering, not an instructor HTTP endpoint. Handle research access through an approved institutional procedure; do not expose that service as a faculty route.

There is no faculty retry-analysis button. Closing again does not create duplicate jobs. Operators must inspect `jobs` and `analysis_runs` together before deciding whether a fresh run is appropriate. Any direct maintenance script requires separately reviewed scope and access; this documentation does not authorize production data changes.

Earlier runbook content remains in Git history. It described an earlier ProofLoop phase and referenced reports/CI that are not present in this checkout.
