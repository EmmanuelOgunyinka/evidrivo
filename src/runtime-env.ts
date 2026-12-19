/**
 * Whether this process is a real, deployed production instance -- the one
 * condition under which several things must all refuse to activate
 * because each would be actively dangerous there: the fake model
 * provider (src/providers/index.ts) silently reporting every real
 * student assignment as having no misconceptions found; the console
 * mailer (src/server/mailer.ts) writing a live magic-link sign-in token
 * to stdout; the file-backed PGlite fallback (src/db/client.ts) quietly
 * booting an ephemeral, unshared database instead of failing loudly on a
 * misconfigured deploy; and a session cookie
 * (src/app/(auth)/verify/actions.ts) issued without `Secure`, sendable
 * over a plain-HTTP connection an attacker controls.
 *
 * This is deliberately NOT a plain `process.env.NODE_ENV === "production"`
 * check written inline at each of those call sites (which is what all
 * four used to be). `next build` always compiles the app as a production
 * bundle -- Next.js treats "built" and "production" as synonymous for
 * its own bundler's purposes, and folds a `process.env.NODE_ENV ===
 * "production"` comparison written in application code to a hardcoded
 * `true` at build time, regardless of what NODE_ENV is later set to when
 * `next start` actually runs the result (confirmed empirically: inspect
 * the compiled output of any of the four call sites above pre-fix, and
 * the `if` has vanished entirely, replaced by the "production" branch
 * unconditionally). That is exactly the right behavior for a real
 * deployment, which does run `next build && next start` and should
 * always be treated as production -- but it also means NODE_ENV cannot
 * be used to make a *built* app behave as non-production, which is
 * exactly what tests/e2e's assertion 4 requires: proving `/api/cron`
 * works "end to end through the built app" (see task-20-report.md),
 * which needs the fake provider, the console mailer, and (locally, with
 * no real Postgres available) the PGlite fallback all working inside
 * that same built app.
 *
 * PROOFLOOP_ENV is a plain, custom environment variable name Next's
 * bundler has no special knowledge of (unlike `NODE_ENV`, or a
 * `NEXT_PUBLIC_*` name for client bundles), so it is never substituted or
 * folded away at build time -- it survives into a built app as a genuine
 * runtime `process.env` lookup, exactly like `PROOFLOOP_FAKE_PROVIDER`
 * already does. `playwright.config.ts`'s `webServer.env` is the only
 * place that ever sets it (to `"test"`). A real deployment sets nothing
 * here and needs no new required configuration: this simply falls back
 * to the ordinary NODE_ENV check, which -- for a real deployment's own
 * build -- correctly (if for a slightly different reason than intended)
 * always folds to `true` and refuses.
 */
export function isProductionDeployment(): boolean {
  const override = process.env.PROOFLOOP_ENV;
  // C3: this used to be `if (override) return override === "production"`,
  // which meant any truthy value OTHER than exactly "production" --
  // "prod", "staging", a typo, anything -- returned `false` and silently
  // weakened all four guards documented above. `.env.example` ships this
  // variable's name with an empty value, so a deployer setting it to
  // anything plausible-but-wrong (`PROOFLOOP_ENV=prod`) got the opposite
  // of what the name suggests. The polarity is now inverted: only the two
  // values every test-only caller actually sets (`playwright.config.ts`'s
  // `PROOFLOOP_ENV_FOR_SERVER`, `"test"`; and `"development"`, for a
  // plain `next dev` run) are treated as non-production. Every other
  // override value, including one that isn't "production", is treated as
  // production -- an unrecognised value fails safe (fully guarded)
  // instead of failing open.
  if (override === "test" || override === "development") return false;
  return override ? true : process.env.NODE_ENV === "production";
}
