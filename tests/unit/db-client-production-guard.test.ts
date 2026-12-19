import { describe, it, expect, vi, afterEach } from "vitest";

/**
 * Covers C2: a missing DATABASE_URL must never silently boot an
 * ephemeral, unshared PGlite database in production. It's fine for
 * local development and tests (that's the whole point of the fallback),
 * but in production it's a deploy misconfiguration and must throw.
 *
 * Fix-round-1 C1 contract change: the throw used to fire at *import*
 * time, which meant `next build` (which sets NODE_ENV=production and
 * imports every route module) could never succeed without a live
 * database -- exactly what a sealed Docker image build doesn't have.
 * `db` is now a lazy proxy: importing the module is always safe, and
 * the guard instead fires on first *use* (the first property access on
 * `db`, or a call to `dbDriver()`, which is now a function for the same
 * reason). The first two tests below assert that split explicitly; the
 * old single "throws on import" test asserted a contract this fix
 * deliberately removes.
 */
describe("db client production guard", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("does not throw at import time, even with no DATABASE_URL in production", async () => {
    vi.resetModules();
    vi.stubEnv("DATABASE_URL", undefined);
    vi.stubEnv("NODE_ENV", "production");

    await expect(import("@/db/client")).resolves.toBeDefined();
  });

  it("throws on first use when DATABASE_URL is absent and NODE_ENV is production", async () => {
    vi.resetModules();
    vi.stubEnv("DATABASE_URL", undefined);
    vi.stubEnv("NODE_ENV", "production");

    const mod = await import("@/db/client");
    expect(() => mod.dbDriver()).toThrow("DATABASE_URL is not set");
  });

  it("does not fall back to PGlite when DATABASE_URL is set, even in production", async () => {
    vi.resetModules();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DATABASE_URL", "postgres://user:pass@localhost:5432/db");

    const mod = await import("@/db/client");
    expect(mod.dbDriver()).toBe("postgres-js");
  });

  it("still allows the PGlite fallback outside production", async () => {
    vi.resetModules();
    vi.stubEnv("DATABASE_URL", undefined);
    vi.stubEnv("NODE_ENV", "test");

    const mod = await import("@/db/client");
    expect(mod.dbDriver()).toBe("pglite");
  });
});
