import { afterEach, describe, expect, it, vi } from "vitest";
import { isProductionDeployment } from "@/runtime-env";

/**
 * Covers the fix-round-1 finding (task-20-report.md): `next build` always
 * folds `process.env.NODE_ENV === "production"` to a hardcoded `true` in
 * the compiled app, which made every guard keyed to it permanently
 * unreachable through the *built* app tests/e2e/journey.spec.ts and
 * a11y.spec.ts both run against. `PROOFLOOP_ENV`, when set, must take
 * priority over NODE_ENV -- that override is the only way the E2E suite
 * unlocks the fake provider, the console mailer, the PGlite fallback,
 * and the non-Secure session cookie inside a real `next build` output.
 * When PROOFLOOP_ENV is unset, behaviour must fall back to the ordinary
 * NODE_ENV check unchanged, so every pre-existing NODE_ENV-based test
 * (db-client-production-guard, mailer, provider-selector) keeps passing
 * untouched.
 */
describe("isProductionDeployment", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("falls back to NODE_ENV when PROOFLOOP_ENV is unset: production", () => {
    vi.stubEnv("PROOFLOOP_ENV", undefined);
    vi.stubEnv("NODE_ENV", "production");
    expect(isProductionDeployment()).toBe(true);
  });

  it("falls back to NODE_ENV when PROOFLOOP_ENV is unset: non-production", () => {
    vi.stubEnv("PROOFLOOP_ENV", undefined);
    vi.stubEnv("NODE_ENV", "test");
    expect(isProductionDeployment()).toBe(false);
  });

  it("PROOFLOOP_ENV=test overrides a NODE_ENV that reads production", () => {
    vi.stubEnv("PROOFLOOP_ENV", "test");
    vi.stubEnv("NODE_ENV", "production");
    expect(isProductionDeployment()).toBe(false);
  });

  it("PROOFLOOP_ENV=production overrides a NODE_ENV that reads non-production", () => {
    vi.stubEnv("PROOFLOOP_ENV", "production");
    vi.stubEnv("NODE_ENV", "test");
    expect(isProductionDeployment()).toBe(true);
  });

  /**
   * C3: `if (override) return override === "production"` treated any
   * truthy, non-"production" override as `false` -- silently disabling
   * the fake provider, console mailer, PGlite fallback, and the
   * `Secure` cookie flag guards for a deployment that set
   * `PROOFLOOP_ENV=prod` or `=staging`, both entirely plausible values
   * given `.env.example` ships this variable's bare name. The fix
   * inverts the polarity: only the two explicitly recognised
   * non-production values ("test", "development") weaken a guard, and
   * every other override -- "prod", "staging", or anything else --
   * must now be treated as production.
   */
  it("PROOFLOOP_ENV=prod is treated as production, not silently as non-production", () => {
    vi.stubEnv("PROOFLOOP_ENV", "prod");
    vi.stubEnv("NODE_ENV", "test");
    expect(isProductionDeployment()).toBe(true);
  });

  it("PROOFLOOP_ENV=staging is treated as production, not silently as non-production", () => {
    vi.stubEnv("PROOFLOOP_ENV", "staging");
    vi.stubEnv("NODE_ENV", "test");
    expect(isProductionDeployment()).toBe(true);
  });

  it("an arbitrary, unrecognised PROOFLOOP_ENV value is treated as production", () => {
    vi.stubEnv("PROOFLOOP_ENV", "whatever-a-deployer-typed");
    vi.stubEnv("NODE_ENV", "development");
    expect(isProductionDeployment()).toBe(true);
  });

  it("PROOFLOOP_ENV=development is still treated as non-production", () => {
    vi.stubEnv("PROOFLOOP_ENV", "development");
    vi.stubEnv("NODE_ENV", "production");
    expect(isProductionDeployment()).toBe(false);
  });
});
