# Architecture

Evidrivo is one Next.js application. Public routes, faculty routes, student token routes, server actions and the scheduled route run in that application.

```mermaid
flowchart TD
  Faculty[Faculty browser] --> Auth[Email link and session services]
  Auth --> Mail[Nodemailer SMTP]
  Mail --> SMTP[External mail provider]
  Faculty --> UI[Next.js App Router and server actions]
  Student[Student browser with individual token] --> Consent[Consent and response actions]
  UI --> Services[Ownership-checked server services]
  Consent --> Services
  Services --> DB[(PostgreSQL via Drizzle)]
  Services --> Draft[Question drafting provider]
  Draft --> AI[Anthropic API]
  Services --> Queue[Durable jobs table]
  Queue --> DB
  Scheduler[External scheduler with bearer secret] --> Cron[GET /api/cron]
  Cron --> Jobs[Lease and retry job runner]
  Jobs --> Analysis[Response analysis and validation gates]
  Analysis --> AI
  Analysis --> DB
  Jobs --> Retention[Retention and auth cleanup]
  Retention --> DB
  Services --> Review[Human review and status derivation]
  Review --> DB
```

## Boundaries and state

- `src/app/`: public `/`, `/sign-in`, `/verify`, faculty route group, `/c/[token]` and `/api/cron`. Route groups do not change URLs.
- `src/server/`: auth, checkpoints, consent, participants, review, summary, export, retention, jobs, logging and audit services.
- `src/db/schema.ts` and `src/db/migrations/`: relational schema and migrations. The lazy client chooses PostgreSQL or non-production PGlite.
- `src/assessment-engine/`: provider contract, policies, validation gates and status derivation.
- `src/providers/`: real Anthropic and deterministic test providers.
- `src/components/mobile-navigation.tsx`: nonmodal disclosure, never an authorization boundary.

Courses belong to instructors. Checkpoints move from draft to published to closed. Questions link to objectives and one of three question kinds. Participants have individual bearer links and pseudonyms. Responses, consent, analysis runs, groups, review decisions, overrides and audits are persisted. Audit events are not a separate immutable external audit system.

Email/session tokens are hashed. The faculty layout requires a session; services check ownership again. Student links represent participant access, not student accounts.

## Background execution and scaling

Closing a checkpoint queues analysis. Cron enqueues retention once per UTC date and processes up to ten due jobs per call. Leases, fencing tokens, bounded attempts and retry classification support repeated invocations. Failed analysis gates and failed jobs are distinct states; HTTP 200 does not mean every analysis succeeded.

No scheduler infrastructure is checked in. See [deployment](DEPLOYMENT.md). Docker builds Node 22 standalone output; startup applies migrations. Filesystem PGlite cannot be a shared production database. Institutional tenants/roles, distributed caching and billing are absent. Measure queue throughput, AI costs, request timeouts, connection limits and migration concurrency before scaling.
