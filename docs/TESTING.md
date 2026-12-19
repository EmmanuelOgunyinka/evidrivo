# Testing

Use Node 22, `npm ci` and synthetic fixtures. Never supply production credentials: integration tests mutate shared tables.

```sh
npm run lint
npm run typecheck
npm test
npm run build
npm run check:licenses
npm run check:licenses:dev
npm run test:e2e
```

Vitest runs unit and integration projects. Integration files run serially because of shared data. The no-network setup blocks unexpected calls. Coverage includes provider/gates, auth, consent, schema, checkpoints, participants, jobs, review, exports, retention and logs; no live Anthropic/SMTP evaluation.

Playwright applies migrations, builds and starts the standalone app through `scripts/e2e-server.mjs`. It uses fake AI/console mail. Without `DATABASE_URL`, it recreates **only `.pglite-e2e`**, a disposable suite store. With a URL, it uses that database; select a separate test instance. Ignored `.e2e-server.log` contains synthetic sign-in links and must not be published.

Install matching Chromium if absent: `npx playwright install chromium`. Stop unrelated servers on localhost:3000: non-CI configuration can reuse an existing server, so verify which app is running. `PROOFLOOP_ENV=test` unlocks fixtures in a built app; never deploy that setting.

## Browser coverage

- `journey.spec.ts`: sign-in, course, approve/publish, student response, background jobs, human review and export.
- `a11y.spec.ts`: axe WCAG 2 A/AA on consent/form/review; labels, keyboard moves and no surveillance/paste blocking.
- `navigation.spec.ts`: public/faculty disclosure, toggle, selection, close, Escape/focus return, outside interaction, resize and desktop visibility.
- `responsive.spec.ts`: public/auth/faculty/student fixtures at **320, 360, 375, 390, 414, 768, 1024 and 1440px**, long content, document/element bounds and axe.

Axe is a bounded automated check, not WCAG certification. Keyboard tests supplement it. Real-device and assistive-technology checks remain; Chromium emulation is not Safari/iOS verification. Synthetic invalid-link routes check error behavior without causing production failures.

No `.github/workflows` directory exists in the audited repository. Local results do not create enforced GitHub checks or branch protection. See the PR report for executed commands, counts and limitations.
