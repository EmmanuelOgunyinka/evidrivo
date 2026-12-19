# Evidrivo

> **This project is no longer maintained. It is shared as-is for learning and reuse.**

**Go beyond the answer. See the understanding.**

Evidrivo is a faculty-centered, AI-assisted learning-evidence app for college
courses. After an assignment, faculty publish a short checkpoint of three
"explain your reasoning" questions. Students answer through individual links,
without student accounts. Claude groups the answers into response patterns with
exact quoted excerpts, and faculty confirm, reject or correct every group before
deciding what to teach next. It was built for instructors, starting with
introductory statistics, who want evidence of how students understand an idea,
not only whether they got the answer right. It was prepared for a small pilot
with consenting adult students.

Evidrivo is the name of the original project. Forks and copies are not the
official Evidrivo and must not present themselves as such. If you publish a fork,
give it your own name. (The code still uses the working name `proofloop` in
the package name and in `PROOFLOOP_*` variables.)

## Screenshot

The homepage's sample dashboard is labelled "Illustrative example". It is
static sample content, not live analysis.

![Evidrivo homepage with an illustrative sample dashboard](docs/screenshots/home.png)

## What it does

1. Faculty sign in with a one-time email link and create a course with a term and end date.
2. They add assignment text and learning objectives, then draft three questions with Claude or write them by hand.
3. They edit and approve the questions before publishing.
4. Students open individual checkpoint links, choose whether to consent (instructional and research consent are separate), and submit.
5. Closing a checkpoint queues analysis. An external scheduler must call the authenticated `/api/cron` endpoint to process it.
6. Faculty review response groups and excerpts, confirm or reject groups, move responses, override evidence statuses, and export summaries as CSV.

## Principles the code enforces

| Principle | Source / tests | Limit |
| --- | --- | --- |
| Questions require approval before publication | [Checkpoint service](src/server/checkpoints.ts), [tests](tests/integration/checkpoints.test.ts) | Approval does not establish teaching quality. |
| AI cannot set a final evidence status | [Status derivation](src/assessment-engine/status.ts), [tests](tests/unit/status.test.ts) | Human confirmation or override can still be mistaken. |
| Excerpts must match source response text | [Grounding](src/assessment-engine/grounding.ts), [tests](tests/unit/grounding.test.ts) | Exact quotation does not establish a correct interpretation. |
| Unknown or duplicate response membership is rejected | [Membership](src/assessment-engine/membership.ts), [tests](tests/unit/membership.test.ts) | Ambiguous responses may remain ungrouped. |
| Known misconduct/authorship conclusions are blocked | [Prohibited-language gate](src/assessment-engine/prohibited.ts), [tests](tests/unit/prohibited.test.ts) | Pattern matching cannot catch every paraphrase. No AI detector or grading engine is implemented. |
| Instructor access requires ownership | [Checkpoint guards](src/server/checkpoints.ts), [tests](tests/integration/checkpoints.test.ts) | Individual ownership is not institutional role management. |
| Instructional and research consent are separate | [Consent service](src/server/consent.ts), [tests](tests/integration/consent.test.ts) | Pseudonyms cannot remove identities typed in free text. |
| Expired checkpoint data can be purged | [Retention](src/server/retention.ts), [tests](tests/integration/retention.test.ts) | First successful sweep after course end + 90 days; backups and exports need separate policies. |

These controls are not a FERPA, GDPR, SOC 2 or other certification. Read
[security and privacy](docs/SECURITY_AND_PRIVACY.md) before using real student data.

## Tech stack

- Next.js 16 (App Router), React 19, TypeScript
- PostgreSQL through Drizzle ORM; PGlite (in-process Postgres) for local development and tests
- Anthropic Claude API (`@anthropic-ai/sdk`) for question drafts and response grouping
- Nodemailer over SMTP for sign-in email
- Vitest, Playwright and axe-core for tests; ESLint with accessibility rules
- Docker (Node 22, Next standalone output) for deployment

## Run it locally

You need Node.js 22 and npm. No database server, API key or mail server is
needed to start: with `DATABASE_URL` unset, the app uses a local PGlite
database, and sign-in links are printed to the console.

```bash
git clone <this repository>
cd <checkout folder>
npm ci
cp .env.example .env.local     # then edit; leave DATABASE_URL empty for PGlite
npm run db:migrate
npm run dev
```

Open http://localhost:3000/sign-in, enter any email address, and open the
sign-in link from the terminal output.

- `npm run db:migrate` reads the shell's environment, not `.env.local`. Export
  `DATABASE_URL` or `PGLITE_DIR` first if you set them.
- To try analysis without an API key, set `PROOFLOOP_FAKE_PROVIDER=1` (and
  optionally `PROOFLOOP_FAKE_PROVIDER_AUTO_CLUSTER=1`) in development. Fake
  output does not show real analysis quality.
- Analysis runs only when `/api/cron` is called with
  `Authorization: Bearer <CRON_SECRET>`. **That call also runs retention and
  can permanently delete expired data.**

More detail: [getting started](docs/GETTING_STARTED.md).

## Environment variables

Names and descriptions are in `.env.example`. Never commit real values.

| Name | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Production | PostgreSQL connection string. Unset in development to use PGlite |
| `PGLITE_DIR` | No | Folder for the local PGlite database (default `./.pglite`) |
| `ANTHROPIC_API_KEY` | For real analysis | Server-only Claude API key |
| `PROOFLOOP_MODEL_ID` | No | Claude model ID (default `claude-opus-5`); check your account can use it |
| `PROOFLOOP_CONFIDENCE_FLOOR` | No | Review threshold for model confidence (default `0.6`) |
| `APP_URL` | Production | Public HTTPS origin used in email and participant links |
| `SMTP_URL` | Production | SMTP connection URL for sign-in email |
| `MAIL_FROM` | Production | Verified sender address on a domain you own |
| `PROOFLOOP_ALLOWED_EMAIL_DOMAINS` | No | Comma-separated faculty email domains; unset allows any |
| `CRON_SECRET` | Production | Bearer secret for `/api/cron` |
| `PROOFLOOP_ENV`, `PROOFLOOP_FAKE_PROVIDER`, `PROOFLOOP_FAKE_PROVIDER_AUTO_CLUSTER` | Tests only | Never set in production; the app refuses to run fakes there |

## Run the tests

```bash
npm run lint
npm run build
npm run typecheck        # after a build: Next generates the route types it needs
npm test                 # Vitest unit and integration tests (in-memory PGlite)
npm run test:e2e         # Playwright journeys, accessibility and responsive checks
npm run check:licenses   # production dependency license allowlist
```

None of these needs a real database, API key or mail server: tests use
in-memory PGlite, a fake AI provider and a console mailer. See
[testing](docs/TESTING.md).

## Deploy your own copy

The repository includes a `Dockerfile` that builds the standalone Next.js
server and runs database migrations on start (`docker-entrypoint.sh`).

1. Provision PostgreSQL (any provider) and an SMTP service with a verified sender domain.
2. Build the image: `docker build -t <your-image-name> .`
3. Run it on any container host with the production variables above set as
   secrets. Do not set the test-only variables.
4. Point your domain at it with HTTPS, and set `APP_URL` to that origin.
5. Set up an external scheduler (for example a cron job) to call `GET /api/cron`
   with `Authorization: Bearer <CRON_SECRET>`. Review retention first.

The Docker build was never run by the original project, so treat it as
untested. See [deployment](docs/DEPLOYMENT.md) and the [runbook](docs/runbook.md).

## Known limitations and unfinished parts

- **Unmaintained.** No security fixes, dependency updates or support. See `SECURITY.md`.
- **Never piloted with real students.** Consent wording, the data-handling plan
  and IRB questions were drafted but not reviewed by an institution. Consent
  text contains `[INSTITUTION TO SUPPLY: …]` placeholders.
- **The Docker image was never built or deployed** by the original project.
- **Live-model quality is not evaluated.** Tests use fake AI output. There is no
  accuracy benchmark, and model confidence is not a calibrated measure of mastery.
- **No scheduler or worker is included.** Analysis and retention run only when
  something calls `/api/cron`.
- **Not built:** institutional SSO, multi-tenancy and administrator roles, LMS
  integrations, billing, and PDF/DOCX assignment upload. AI detection, misconduct verdicts and automated
  grading are deliberately unsupported.
- **Free text can contain identities**, and it is sent to the AI provider
  during grouping.
- Security and accessibility have not been independently assessed.

See [feature status](docs/FEATURE_STATUS.md) and the
[pilot checklist](docs/pilot-readiness.md).

## Documentation

- [Getting started](docs/GETTING_STARTED.md)
- [Architecture](docs/ARCHITECTURE.md)
- [AI system](docs/AI_SYSTEM.md)
- [Security and privacy](docs/SECURITY_AND_PRIVACY.md)
- [Data handling](docs/data-handling.md)
- [Feature status](docs/FEATURE_STATUS.md)
- [Testing](docs/TESTING.md)
- [Deployment](docs/DEPLOYMENT.md) and [runbook](docs/runbook.md)
- [Dependency policy](docs/dependency-policy.md)
- [Decision log](docs/decision-log.md)

The dated design specifications and plans were not included in the open-source
release; the decision log keeps the decisions.

## License

MIT. See `LICENSE`.

## Credit

Built by Dr. Emmanuel Ogunyinka — Edynora (edynora.com)
