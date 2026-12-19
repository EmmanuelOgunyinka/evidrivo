# Security and privacy

This describes implemented controls and limits, not certification or an approved institutional policy.

## Access and tokens

Random email-link tokens are stored as hashes, expire in 15 minutes and are consumed once on explicit confirmation. Sessions expire after 12 hours. `pl_session` is HttpOnly, SameSite=Lax and Secure in production. Sign-out removes the session. Faculty routes require authentication and services recheck ownership. Student bearer links scope access to a participant; keep them confidential.

Sign-in uses email/IP throttles and neutral responses. `PROOFLOOP_ALLOWED_EMAIL_DOMAINS` is optional; unset permits any email to request a faculty account. “Institutional email address” does not enforce membership. A trusted reverse proxy must overwrite forwarded IP headers. There is no institutional SSO, organization boundary or administrative role provisioning.

Sources: `src/server/auth.ts`, `checkpoints.ts`, `participants.ts`, and `src/app/(auth)/verify/actions.ts`; integration tests cover tokens, ownership and access.

## Data and external processing

The database holds instructor email, course/assignment material, pseudonymous participants, responses, consent versions, analysis output, decisions, jobs and audits. The student workflow has no name/email fields or accounts. Pseudonyms do not ensure anonymity: instructors distribute links, and free text may identify students.

Anthropic processes drafting and response inputs; SMTP handles sign-in mail. Vendor processing, retention, region and agreements require external review. Response text has no application-level encryption at rest; hosting/database encryption and backups are operator responsibilities.

Instructional and research consent are separate/versioned; research is off by default. Research export filters current eligible consent and omits participant labels. Instructor CSV is ownership scoped and escapes spreadsheet formula triggers. Downloads leave application control.

**Consent gap:** existing wording calls answers “anonymous” and says AI never sees identity. This is stronger than free-text processing can guarantee. Institution/contact placeholders also need a reviewed consent revision before real student use. Existing versions remain historical records; do not treat the copy as institutionally approved.

## Logs and deletion

The logger allowlists/redacts fields and audits use structural metadata. This does not cover all infrastructure logs or arbitrary future logging. The development mailer prints sign-in links; production refuses console fallback when SMTP is absent.

Auth cleanup removes expired throttle records, including raw IP keys. Retention removes expired checkpoint-associated data on the first successful sweep after course end + 90 days. Participant deletion is ownership checked with UI confirmation. Course/instructor records are not blanket purged. Backups, exports, external copies and platform logs need their own retention policy.

`GET /api/cron` refuses missing/mismatched bearer secrets. Authorized calls process jobs **and irreversible deletion**. Keep credentials private. `PROOFLOOP_ENV=test` or `development` deliberately enables local behavior in a built app and must never be deployed.

## Pilot review

Review consent/contact text, faculty domains, vendor agreements, data location, secrets, backups, deletion and incident procedures. Obtain independent security/accessibility assessment. No published security reporting policy, penetration-test evidence, certification or institutional admin console is included. Coordinate reports privately with the owner; never post student records or credentials in issues.

See [deployment](DEPLOYMENT.md), [AI system](AI_SYSTEM.md) and [pilot checklist](pilot-readiness.md).
