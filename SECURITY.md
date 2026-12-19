# Security policy

**This project is no longer maintained. Security issues will not be fixed.**

Evidrivo is shared as-is for learning and reuse. There is no supported version,
no security contact and no disclosure process. Reports sent to the author will
not lead to a fix or a release.

If you run your own copy, you are responsible for its security, including:

- reviewing the code and its dependencies before handling real student data;
- keeping secrets (`DATABASE_URL`, `ANTHROPIC_API_KEY`, `SMTP_URL`,
  `CRON_SECRET`) in your hosting provider's secret store, never in Git;
- never setting the test-only variables (`PROOFLOOP_ENV`,
  `PROOFLOOP_FAKE_PROVIDER*`) in production;
- your institution's privacy, consent, research-ethics and retention obligations.

If you find a vulnerability, fix it in your own fork. Please do not open public
issues that contain student responses, sign-in links or secrets.

The controls the code implements are described in
`docs/SECURITY_AND_PRIVACY.md`. They have not been independently audited.
