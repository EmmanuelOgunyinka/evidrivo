import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle as drizzlePostgresJs } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { PGlite } from "@electric-sql/pglite";
import { isProductionDeployment } from "@/runtime-env";
import * as schema from "./schema";

export const migrationsFolder = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "migrations",
);

/**
 * Driver selection.
 *
 * `DATABASE_URL` set -> postgres.js against a real PostgreSQL server. This
 * is what CI and production use, and nothing about that path changes. It
 * is never auto-migrated here -- that stays the explicit `npm run
 * db:migrate` step, exactly as the brief specifies.
 *
 * `DATABASE_URL` absent -> PGlite (a real PostgreSQL engine compiled to
 * WebAssembly, not an emulator: enums, transactions, unique indexes, and
 * check constraints all behave for real). This fallback is for local
 * development and tests ONLY. In production a missing `DATABASE_URL` is a
 * deploy misconfiguration -- renamed or dropped from a deploy config --
 * not an invitation to boot a database nobody else can see and that
 * evaporates on restart, so that combination throws instead of silently
 * booting an ephemeral, unshared database.
 *
 * Under Vitest (`VITEST` is set) PGlite is in-memory, so every test file
 * starts from a clean slate. Everywhere else (`next dev`) it is
 * file-backed (`PGLITE_DIR`, defaulting to `./.pglite`) so a dev-server
 * restart or HMR reload doesn't wipe an implementer's course and
 * checkpoint data on every edit.
 *
 * This module never migrates on import. Doing so with a top-level
 * `await` would make this module resolve to top-level-await CJS output
 * whenever a plain `tsx` script (a future seed/purge/backfill script)
 * imports it, since this package has no `"type": "module"` -- esbuild
 * rejects that. See `tests/setup/no-network.ts` for how the in-memory
 * test database gets its schema, and `src/db/migrate.ts` for how the
 * file-backed dev database gets migrated.
 *
 * Both branches produce the same `db` shape and `Db` type, so no
 * consumer needs to know or care which driver is active. Never log the
 * connection string -- only which driver was selected.
 */
function createDb() {
  const url = process.env.DATABASE_URL;

  if (url) {
    const queryClient = postgres(url, { max: 10 });
    console.log("[db] driver=postgres-js");
    return { db: drizzlePostgresJs(queryClient, { schema }), driver: "postgres-js" as const };
  }

  // See src/runtime-env.ts for why this is not a plain
  // `process.env.NODE_ENV === "production"` check: that folds to `true`
  // unconditionally in any `next build` output, which would make this
  // fallback permanently unreachable in the built app tests/e2e's
  // journey.spec.ts runs against locally (no real Postgres available;
  // see tests/e2e/env.ts's PGLITE_E2E_DIR).
  if (isProductionDeployment()) {
    throw new Error("DATABASE_URL is not set");
  }

  const inMemory = Boolean(process.env.VITEST);
  const client = inMemory ? new PGlite() : new PGlite(process.env.PGLITE_DIR ?? "./.pglite");
  console.log(`[db] driver=pglite (${inMemory ? "in-memory" : "file-backed"})`);
  return { db: drizzlePglite(client, { schema }), driver: "pglite" as const };
}

/**
 * `createDb()` is NOT called at module scope. `next build` sets
 * `NODE_ENV=production` and imports every route module (including ones
 * that import `db`) to collect its page data, with no real database
 * anywhere near a build machine -- Task 21's Docker image build is
 * exactly this situation. Importing a module must never require a live
 * database; only actually using one should. So `db` below is a proxy
 * that defers `createDb()` to the first property access on it (the
 * first `db.query...`/`db.select()`/etc a request actually makes), and
 * the production guard above still fires at that point -- a
 * misconfigured deploy still fails loudly on its first query, before it
 * serves anything, exactly as before. It just no longer fails during the
 * build step that produces the deployable image in the first place.
 */
declare global {
  var __proofloopDb: ReturnType<typeof createDb> | undefined;
}

/**
 * Fix-round-1 (task-20-report.md) finding: caching `createDb()`'s result
 * in a plain module-scoped variable is NOT a real process-wide singleton
 * for `next build && next start`. Next's per-route code splitting gives
 * separate routes independently-evaluated copies of this module --
 * confirmed empirically running tests/e2e/journey.spec.ts against the
 * PGlite fallback: a single running server process logged "[db]
 * driver=pglite" twice, and a question's analysis run committed by the
 * `/api/cron` route's copy of this module was invisible to a
 * `/checkpoints/[id]/author` request served moments later by a
 * *different* copy, each of which had independently opened its own
 * `PGlite` instance against the same on-disk directory. PGlite supports
 * exactly one process-wide instance per data directory (unlike
 * postgres.js, which tolerates multiple independent connection pools to
 * the same real server just fine, which is why this never surfaced with
 * `DATABASE_URL` set) -- a second instance simply does not see the
 * first one's writes. Caching on `globalThis` instead, under a name
 * every one of those separately-evaluated module copies shares, is the
 * same fix the wider Next.js community already uses for the identical
 * problem with a module-scoped PrismaClient.
 *
 * Vitest is the one exception: `vi.resetModules()` (see
 * tests/unit/db-client-production-guard.test.ts, which resets modules
 * between differently-stubbed-env scenarios and expects a brand-new
 * driver decision each time) intentionally gives each test a fresh copy
 * of this module, and a plain module-scoped cache is exactly right
 * there -- a globalThis-backed one would leak a stale decision across
 * tests, since globalThis outlives a module reset.
 */
let cachedForVitest: ReturnType<typeof createDb> | null = null;
function resolved(): ReturnType<typeof createDb> {
  if (process.env.VITEST) {
    if (!cachedForVitest) cachedForVitest = createDb();
    return cachedForVitest;
  }
  if (!globalThis.__proofloopDb) globalThis.__proofloopDb = createDb();
  return globalThis.__proofloopDb;
}

type DbShape = ReturnType<typeof createDb>["db"];

/**
 * `vi.spyOn(db, "transaction")` (see tests/integration/analysis.test.ts)
 * reads a property descriptor for "transaction", then reassigns it with
 * `Object.defineProperty` and restores the original the same way later.
 * A bare pass-through `get` trap would let that assignment land on the
 * proxy's own (unused) target instead of ever being consulted, so the
 * mock would silently never take effect. This small overrides map is
 * consulted first by every trap below, so spying/stubbing a method on
 * `db` behaves exactly as it would on a plain object.
 */
const overrides = new Map<PropertyKey, PropertyDescriptor>();

function realDb(): Record<PropertyKey, unknown> {
  return resolved().db as unknown as Record<PropertyKey, unknown>;
}

export const db: DbShape = new Proxy({} as DbShape, {
  get(_target, prop) {
    if (overrides.has(prop)) return overrides.get(prop)!.value;
    const real = realDb();
    const value = Reflect.get(real, prop, real);
    return typeof value === "function" ? value.bind(real) : value;
  },
  set(_target, prop, value) {
    overrides.set(prop, { value, writable: true, enumerable: true, configurable: true });
    return true;
  },
  has(_target, prop) {
    return overrides.has(prop) || prop in realDb();
  },
  defineProperty(_target, prop, descriptor) {
    overrides.set(prop, descriptor);
    return true;
  },
  deleteProperty(_target, prop) {
    return overrides.delete(prop);
  },
  getOwnPropertyDescriptor(_target, prop) {
    if (overrides.has(prop)) return overrides.get(prop);
    const real = realDb();
    const descriptor = Object.getOwnPropertyDescriptor(real, prop);
    // A method looked up through `get` above (e.g. `transaction`) lives on
    // `real`'s prototype chain, not as `real`'s own property, so a plain
    // `getOwnPropertyDescriptor(real, prop)` would miss it. Synthesize an
    // own, configurable descriptor from the same value `get` would return,
    // so `Object.getOwnPropertyDescriptor(db, "transaction")` (what
    // `vi.spyOn` calls first) finds something to spy on.
    if (descriptor) return descriptor;
    if (prop in real) {
      const value = Reflect.get(real, prop, real);
      return {
        value: typeof value === "function" ? value.bind(real) : value,
        writable: true, enumerable: true, configurable: true,
      };
    }
    return undefined;
  },
}) as DbShape;

export type Db = DbShape;

/**
 * A function, not a plain export, for the same reason `db` is a proxy:
 * reading which driver got selected is itself a use of the database
 * (it's the outcome of `createDb()`), so it must not force
 * initialisation at import time either.
 */
export function dbDriver(): "postgres-js" | "pglite" {
  return resolved().driver;
}
