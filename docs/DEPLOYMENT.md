# Deployment and operations

Docker uses Node 22 multistage builds and Next standalone output. `docker-entrypoint.sh` applies migrations then starts the server. Hosting accounts (for example Render, Neon or Cloudflare) are not provisioned by this repository.

| Variable | Production configuration |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string with provider-required TLS/connection limits. |
| `APP_URL` | Canonical HTTPS origin for emails/participant links. |
| `SMTP_URL` | Private SMTP connection URL; Render does not automatically supply a mail service. |
| `MAIL_FROM` | Verified sender. Default `evidrivo@example.edu` is a placeholder. |
| `ANTHROPIC_API_KEY` | Server-only credential for real drafting/grouping. |
| `PROOFLOOP_MODEL_ID` | Account-supported model; code default `claude-opus-5` does not guarantee access. |
| `PROOFLOOP_CONFIDENCE_FLOOR` | Review threshold, default `0.6`. |
| `PROOFLOOP_ALLOWED_EMAIL_DOMAINS` | Optional comma-separated domains; unset permits any faculty email. Review deliberately. |
| `CRON_SECRET` | Strong private bearer secret shared with the scheduler. |
| `PORT` / `HOSTNAME` | Platform listen settings; see Dockerfile defaults. |

Remove `PROOFLOOP_ENV=test`/`development`, fake-provider flags and PGlite deployment storage. The custom environment override unlocks local behavior even in built output. Legacy `PROOFLOOP_*` names remain valid config after branding.

Resend can provide SMTP, but integration is Nodemailer, not its HTTP API. Obtain provider credentials and verify a domain you own; construct an encoded SMTP URL. A Render `onrender.com` address is not your owned mail domain.

## Release

1. Review PR/checks; back up the database and inspect migrations.
2. Configure secrets, canonical domain/TLS, trusted proxy headers, model access and verified sender.
3. Build with `docker build -t evidrivo .`; supply secrets externally. Coordinate startup migrations across replicas.
4. Check public/auth routes, real mail, synthetic submission and approved staging model behavior.
5. Activate scheduling only after reviewing irreversible retention and obtaining operational authorization.

An external scheduler calls `GET /api/cron` with `Authorization: Bearer <CRON_SECRET>`, never a query-string secret. Select cadence against request timeouts/backlog. Each call processes up to ten due jobs and queues retention once daily. **Calls can permanently delete expired checkpoint/student data.** Inspect job state, failed analysis runs, retries and retention results; HTTP status alone is insufficient. No scheduler/monitoring infrastructure is included here.

## Rollback

Record the deployed commit/image and environment revision. For this UI/docs-only branch, redeploy the prior image if routes/assets regress; there is no new migration. Other releases need migration compatibility review. Database restore needs an approved provider process and may lose new work; stopping scheduling cannot recover deleted data.

For suspected unauthorized access, stop affected automation, rotate exposed credentials, restrict access and follow the institution's incident process. Backups, exports and platform logs need separate retention. See [security and privacy](SECURITY_AND_PRIVACY.md).
