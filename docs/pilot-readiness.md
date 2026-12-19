# Evidrivo pilot readiness

This is a readiness checklist, not evidence that an institution has approved a pilot.

- Review the current consent version (`src/content/consent.ts`): replace institutional/contact placeholders through a versioned revision and correct claims of guaranteed anonymity. Do not rewrite historical consent records.
- Obtain the institution's determination about instructional use and any research approvals before collecting real data. The application does not validate these approvals.
- Review hosting/database/email/AI agreements, processing location, backups and retention for copies outside the application.
- Set real SMTP, verified sender, durable PostgreSQL, HTTPS origin, model credentials/access and an appropriate faculty-domain restriction. Remove all development/test override settings.
- Verify proxy headers and resource ownership in staging; review secrets and incident procedures.
- Review and authorize external scheduling: cron processes analysis and irreversible course-end + 90-day retention. Confirm job/analysis states and deletion behavior using synthetic fixtures.
- Build/run the actual Docker image against staging PostgreSQL. Standalone browser tests alone do not certify the container or platform configuration.
- Complete screen-reader, keyboard and real-device checks as well as automated browser/axe tests. Test long course names and student responses.
- Evaluate representative model output with faculty across the pilot's disciplines. Document ambiguous/ungrouped results and the operator-only failure-recovery path; no faculty retry button exists.
- Agree support ownership, costs, success criteria, opt-out/deletion handling and pilot exit procedures.

Use [Deployment](DEPLOYMENT.md), [Security and privacy](SECURITY_AND_PRIVACY.md), [Testing](TESTING.md) and [Feature status](FEATURE_STATUS.md) for implementation details. Prior readiness notes remain in Git history; old task-report and CI claims are not current verification evidence.
