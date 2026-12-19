# Feature status

Status describes repository code, not a live deployment claim.

| Capability | Status | Evidence / limits |
| --- | --- | --- |
| Email-link sign-in/sign-out | Implemented | `src/server/auth.ts`; SMTP required for real delivery, domain restriction optional. |
| Course/objective/checkpoint authoring | Implemented | `src/server/checkpoints.ts`; individual instructor ownership. |
| Three question kinds, drafts, edits, approval | Implemented | Author screen/service; real AI requires account access. |
| Individual links, consent, submission, completion codes | Implemented | Participant/consent services and `/c/[token]`; no student accounts. |
| Durable analysis jobs, retries and leases | Implemented | Jobs/analysis services; external invocation required. |
| Automatic scheduling | Partially implemented | Protected cron route exists; scheduler provisioning is external/absent here. |
| Human group review, movement and overrides | Implemented | Review service and status derivation. |
| Summary, confirmed patterns and participant detail | Implemented | Summary and faculty screens; no automatic grading. |
| Instructor/research CSV | Implemented | Export service; research path is operator-only, no instructor HTTP route. |
| Retention/participant deletion | Implemented | Retention service; backup/export copies outside control. |
| Public sample workspace | Demonstration only | Homepage labeled illustrative example. |
| Public/faculty mobile navigation | Implemented | Shared disclosure; navigation browser regressions. |
| Institutional privacy/operational readiness | Partially implemented | Controls exist; consent, agreements and independent review remain. |
| SSO, tenant organizations, admin roles | Planned; no implementation | No organization schema or provisioning. |
| LMS, billing, subscriptions, cross-institution analytics | Planned; no implementation | Roadmap options, not release commitments. |
| AI detector, misconduct verdicts, grading | Outside scope | No such engine; known prohibited conclusions gated. |

See [testing](TESTING.md) and [AI limitations](AI_SYSTEM.md). Passing control tests does not establish universal safety or teaching effectiveness.
