# Getting started

Use Node.js 22 and npm: `npm ci`. Production uses PostgreSQL; local development can use PGlite without Docker.

Clone the repository and enter the checkout:

```sh
git clone <this repository>
cd <checkout folder>
npm ci
```

1. Copy `.env.example` to `.env.local` and review it.
2. For PGlite, remove/empty `DATABASE_URL`. The example PostgreSQL URL is a placeholder, not a running database. Default storage is `.pglite`; `PGLITE_DIR` can select another disposable directory.
3. For your own PostgreSQL, set its actual connection string. Never use production for tests.
4. **The `db:migrate` script reads process environment, not `.env.local`.** Export matching `DATABASE_URL`/`PGLITE_DIR` before migration. With neither set it migrates default PGlite. Next itself loads `.env.local` for the app.
5. Run `npm run db:migrate`, then `npm run dev`. Visit `http://localhost:3000/sign-in`.

For example, PowerShell with local PostgreSQL:

```powershell
$env:DATABASE_URL = 'postgres://USER:PASSWORD@localhost:5432/LOCAL_DATABASE'
npm run db:migrate
npm run dev
```

Use real local credentials in place of placeholders. Without `SMTP_URL` in development, console output contains the sign-in email link. Open it and confirm sign-in. Never publish logs containing live links.

## AI and mail

Manual authoring needs no AI key. Real drafts/grouping need `ANTHROPIC_API_KEY` and an account-supported `PROOFLOOP_MODEL_ID`. The code defaults to `claude-opus-5`; verify account access rather than assuming this default is available.

For deterministic fixtures, enable `PROOFLOOP_FAKE_PROVIDER=1` and optionally `PROOFLOOP_FAKE_PROVIDER_AUTO_CLUSTER=1` in development only. Fake output does not demonstrate educational quality.

```dotenv
APP_URL=http://localhost:3000
SMTP_URL=smtps://SMTP_USERNAME:SMTP_PASSWORD@SMTP_HOST:465
MAIL_FROM=Evidrivo <signin@YOUR_VERIFIED_DOMAIN>
ANTHROPIC_API_KEY=YOUR_PRIVATE_API_KEY
PROOFLOOP_MODEL_ID=YOUR_ACCOUNT_SUPPORTED_MODEL
CRON_SECRET=YOUR_RANDOM_LOCAL_SECRET
```

These are placeholders. URL-encode reserved characters in SMTP credentials. The integration is Nodemailer SMTP, not Resend's HTTP SDK.

## Try the workflow

Create a course with a future end date, add assignment text/objectives, prepare and approve three questions, publish and generate participant links. Use a separate browser context for a student. Consent, submit synthetic text, then close the checkpoint as faculty.

Analysis stays queued until `/api/cron` runs with its bearer secret. **That call also runs retention and may permanently delete expired data.** Use disposable local fixtures. See [deployment](DEPLOYMENT.md) and [testing](TESTING.md).

| Symptom | Check |
| --- | --- |
| Migration connection refused | Remove the placeholder URL for PGlite or start your PostgreSQL instance. |
| No email | Check console in development; for SMTP check credentials, verified sender and provider logs. |
| Link expired/used | Request another; links expire in 15 minutes and work once. |
| Queued analysis | Check cron invocation, secret, jobs and AI configuration. |
| No usable groups | Review manually; ambiguity/validation failure does not imply correct understanding. |
| Windows build junction error | Check trusted filesystem/build permissions; do not disable runtime safeguards. |
