import * as path from "node:path";

/**
 * Shared between playwright.config.ts and every spec file, so the two
 * never drift.
 *
 * DATABASE_URL: a REAL Postgres, taken from the environment exactly as
 * given -- never invented. CI's E2E job sets this to its own Postgres
 * service the same way the existing `check` job does, and the suite runs
 * against a real server there, which is worth having. When it is unset
 * (the normal case on a developer machine with no local Postgres/Docker),
 * this is `undefined` and playwright.config.ts falls back to a dedicated,
 * file-backed PGlite directory instead (see PGLITE_E2E_DIR below) -- the
 * same real-Postgres-compiled-to-WebAssembly engine src/db/client.ts
 * already uses for `next dev` and the integration suite, just pointed at
 * its own directory so this suite never disturbs an implementer's normal
 * dev database. Deliberately never defaulted to a guessed local
 * connection string: an invented one that happens to be unreachable
 * produces a confusing ECONNREFUSED at migration time instead of a clean,
 * intentional "no real Postgres was provided, use PGlite" decision.
 */
export const DATABASE_URL = process.env.DATABASE_URL;

/** Project root, used to resolve the server log and the E2E PGlite directory. */
export const PROJECT_ROOT = path.resolve(__dirname, "..", "..");

/**
 * Dedicated to this suite alone, and wiped before every local run (see
 * scripts/e2e-server.mjs) so the journey test always starts from a known,
 * empty database -- separate from the ordinary dev database at
 * `./.pglite` (src/db/client.ts's own default) so running `test:e2e`
 * never wipes or corrupts an implementer's own dev course/checkpoint
 * data. Only used when DATABASE_URL is unset; ignored entirely in CI.
 */
export const PGLITE_E2E_DIR = path.join(PROJECT_ROOT, ".pglite-e2e");

/**
 * Sent as "Authorization: Bearer <value>" to /api/cron by the journey
 * test. Matches whatever is passed to the server via webServer.env.
 */
export const CRON_SECRET =
  process.env.PROOFLOOP_E2E_CRON_SECRET ?? "e2e-test-cron-secret-do-not-use-in-production";

/**
 * `next start` preserves NODE_ENV when it is already set in its
 * environment (see next/dist/bin/next: `process.env.NODE_ENV =
 * process.env.NODE_ENV || defaultEnv`), so this keeps it at a "standard"
 * value Next recognises (see next/dist/bin/next's `standardEnv` list)
 * rather than leaving it to default to "production". This alone is NOT
 * what unlocks the fake provider / console mailer / PGlite fallback in
 * the built app, though -- see PROOFLOOP_ENV_FOR_SERVER below and
 * src/runtime-env.ts for why NODE_ENV cannot do that job for a `next
 * build` output.
 */
export const NODE_ENV_FOR_SERVER = "test";

/**
 * `next build` always compiles the app as a production bundle and folds
 * every `process.env.NODE_ENV === "production"` check written in
 * application code to a hardcoded `true`, regardless of what NODE_ENV is
 * later set to when `next start` runs the result (see src/runtime-env.ts
 * for the full explanation and the empirical evidence). Setting
 * `NODE_ENV="test"` above is therefore not enough on its own: without
 * this, getProvider() (src/providers/index.ts) permanently REFUSES to
 * construct the fake provider, getMailer() (src/server/mailer.ts)
 * permanently REFUSES to fall back to ConsoleMailer, src/db/client.ts's
 * PGlite fallback is permanently unreachable, and the session cookie
 * verifyAction() sets is permanently marked Secure -- every one of them
 * baked in at build time, unfixable by anything set only at `next
 * start`. PROOFLOOP_ENV is a plain custom variable Next's bundler has no
 * special knowledge of, so it survives into the built app as a genuine
 * runtime lookup and overrides the (otherwise permanently-"production")
 * NODE_ENV-based check in each of those four places.
 */
export const PROOFLOOP_ENV_FOR_SERVER = "test";

export const E2E_SERVER_LOG = path.join(PROJECT_ROOT, ".e2e-server.log");

export const BASE_URL = "http://localhost:3000";
