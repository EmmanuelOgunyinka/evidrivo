#!/bin/sh
# Runs pending database migrations, then starts the server.
#
# `node --experimental-strip-types` -- not `npm run db:migrate` (which
# shells out to `tsx`) -- runs src/db/migrate.ts directly. tsx is a
# devDependency: pulling it (and its esbuild dependency) into this image
# would be the easy path, but src/db/migrate.ts has no TypeScript-only
# syntax (no enums, no decorators, no namespaces) for Node's built-in type
# stripping to choke on, so the equivalent command runs with no extra
# dependency at all. Verified locally (not inside a container -- see
# task-21-report.md) against a real file-backed PGlite migration, which
# exercises the same dynamic-import code path used against real Postgres.
#
# Runs on every container start, not only the first: drizzle's migrator
# tracks applied migrations in the target database and is a no-op for
# ones already applied, so this is safe to repeat on every restart/redeploy
# and requires no separate one-shot job or manual step.
set -e

echo "[entrypoint] running database migrations..."
node --experimental-strip-types src/db/migrate.ts

echo "[entrypoint] starting server..."
exec "$@"
