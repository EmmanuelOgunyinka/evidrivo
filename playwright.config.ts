import { defineConfig } from "@playwright/test";
import {
  BASE_URL,
  CRON_SECRET,
  DATABASE_URL,
  NODE_ENV_FOR_SERVER,
  PGLITE_E2E_DIR,
  PROOFLOOP_ENV_FOR_SERVER,
} from "./tests/e2e/env";

/**
 * Adapted from the task-20 brief's sketch, which named only
 * `PROOFLOOP_FAKE_PROVIDER: "1"` in `webServer.env`. That alone crashes
 * the server on its first request: `next build` always compiles the app
 * as a production bundle, and every production-safety guard keyed to
 * `process.env.NODE_ENV === "production"` (fake provider, console
 * mailer, PGlite fallback, the session cookie's Secure flag) is folded to
 * permanently refuse as a result -- see src/runtime-env.ts and
 * tests/e2e/env.ts's PROOFLOOP_ENV_FOR_SERVER for the full explanation
 * and task-20-report.md for the full list of adaptations.
 */
export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  // The journey test drives one shared checkpoint end-to-end and the
  // a11y test seeds its own separate data -- neither is safe to
  // interleave with a second worker hitting the same real Postgres.
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  reporter: process.env.CI ? "line" : "list",
  use: {
    baseURL: BASE_URL,
    trace: "retain-on-failure",
  },
  webServer: {
    command: "node scripts/e2e-server.mjs",
    url: BASE_URL,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    env: {
      // DATABASE_URL set (CI's own Postgres service, or a developer's own
      // local server): src/db/client.ts uses it via postgres-js, exactly
      // as production does. DATABASE_URL unset (the normal case in this
      // sandbox -- no local Postgres, no working Docker): fall back to a
      // dedicated, file-backed PGlite directory via PGLITE_DIR instead of
      // inventing an unreachable connection string. Either way the same
      // app code runs unmodified -- see src/db/client.ts's driver
      // selection.
      ...(DATABASE_URL ? { DATABASE_URL } : { PGLITE_DIR: PGLITE_E2E_DIR }),
      PROOFLOOP_FAKE_PROVIDER: "1",
      PROOFLOOP_FAKE_PROVIDER_AUTO_CLUSTER: "1",
      CRON_SECRET,
      NODE_ENV: NODE_ENV_FOR_SERVER,
      // See tests/e2e/env.ts's PROOFLOOP_ENV_FOR_SERVER doc comment and
      // src/runtime-env.ts: this, not NODE_ENV, is what actually unlocks
      // the fake provider / console mailer / PGlite fallback / non-Secure
      // session cookie in the BUILT app this webServer runs.
      PROOFLOOP_ENV: PROOFLOOP_ENV_FOR_SERVER,
      // SMTP_URL is deliberately left unset: the journey test reads the
      // magic-link sign-in URL back from ConsoleMailer's stdout (see
      // scripts/e2e-server.mjs and tests/e2e/helpers.ts), and the whole
      // suite must never make a real network call to anything, an SMTP
      // server included.
    },
  },
});
