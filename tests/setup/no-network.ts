/**
 * Global Vitest setup file: blocks every `fetch()` aimed at a real, remote
 * host. Nothing outside this file's allowlist is reachable from a test.
 *
 * Why this exists: `new Anthropic()` with no injected client and no API key
 * does not throw -- it silently constructs a client pointed at the real
 * Anthropic endpoint. A test that forgets to inject a fake/mock client (or
 * a future test file that copies an existing one wrong) would make a real,
 * billed outbound request from a developer machine that may have a real
 * key sitting in `.env`. This guard makes that fail loudly and immediately
 * instead of silently succeeding against production.
 */

import type { PgliteDatabase } from "drizzle-orm/pglite";

const ALLOWED_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

export function isAllowedNetworkHost(hostname: string): boolean {
  return ALLOWED_HOSTS.has(hostname);
}

function hostnameOf(input: RequestInfo | URL): string | null {
  try {
    if (typeof input === "string") return new URL(input, "http://localhost").hostname;
    if (input instanceof URL) return input.hostname;
    return new URL((input as Request).url).hostname;
  } catch {
    return null;
  }
}

const realFetch: typeof fetch = globalThis.fetch;

globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  const hostname = hostnameOf(input);
  if (hostname !== null && !isAllowedNetworkHost(hostname)) {
    return Promise.reject(
      new Error(
        `Network access blocked in tests: fetch() targeted host "${hostname}". ` +
          "Tests must never make a real network request -- inject a fake or mock client instead " +
          "(see FakeModelProvider / the AnthropicLikeClient mock in anthropic-provider.test.ts).",
      ),
    );
  }
  return realFetch(input, init);
}) as typeof fetch;

/**
 * `src/db/client.ts` deliberately never migrates on import (a top-level
 * `await migrate(...)` there would break every future `tsx` script that
 * imports it -- see that file's comment). When the PGlite driver is
 * selected -- i.e. no `DATABASE_URL`, which is the normal case for a
 * developer running tests locally -- give the fresh in-memory database
 * its schema here, once, before any test runs. The postgres-js branch
 * (CI, `DATABASE_URL` set) is intentionally left alone: CI runs
 * `npm run db:migrate` against the real Postgres service before `npm
 * test`, so migrating again here would be redundant and would require
 * this test-only file to hold credentials/behavior for a production
 * driver it has no business touching.
 */
const { db: dbUnderTest, dbDriver, migrationsFolder } = await import("@/db/client");

if (dbDriver() === "pglite") {
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  await migrate(
    dbUnderTest as unknown as PgliteDatabase<Record<string, unknown>>,
    { migrationsFolder },
  );
}
