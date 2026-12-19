import * as path from "node:path";
import { fileURLToPath } from "node:url";

const migrationsFolder = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "migrations",
);

async function main() {
  const url = process.env.DATABASE_URL;

  if (url) {
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const { migrate } = await import("drizzle-orm/postgres-js/migrator");
    const { default: postgres } = await import("postgres");

    const sql = postgres(url, { max: 1 });
    console.log("[db] driver=postgres-js");
    await migrate(drizzle(sql), { migrationsFolder });
    await sql.end();
    console.log("migrations applied");
    return;
  }

  if (process.env.NODE_ENV === "production") {
    // Mirrors src/db/client.ts's production guard: a missing
    // DATABASE_URL in production is a deploy misconfiguration, not an
    // invitation to migrate some throwaway database. Refuse outright
    // rather than reporting success while doing nothing.
    throw new Error(
      "No target database configured: DATABASE_URL is not set. " +
        "Refusing to run migrations with no real target.",
    );
  }

  // Local development only: migrate the same file-backed PGlite database
  // that src/db/client.ts hands to `next dev` (PGLITE_DIR, defaulting to
  // ./.pglite). This is a real, persisted database on disk -- unlike the
  // old behaviour of migrating a fresh in-memory PGlite instance and
  // then closing it, which proved only that the SQL parses and left
  // nothing behind.
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const { PGlite } = await import("@electric-sql/pglite");

  const dir = process.env.PGLITE_DIR ?? "./.pglite";
  const client = new PGlite(dir);
  console.log(`[db] driver=pglite (file-backed: ${dir})`);
  await migrate(drizzle(client), { migrationsFolder });
  await client.close();
  console.log("migrations applied");
}

main().catch((err: unknown) => {
  console.error(err);
  process.exitCode = 1;
});
