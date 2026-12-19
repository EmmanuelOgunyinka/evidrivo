#!/usr/bin/env node
/**
 * Playwright's `webServer.command` for tests/e2e. Runs migrations, builds,
 * then starts the standalone production server -- and, critically, tees
 * the server's stdout/stderr to a log file (`.e2e-server.log`, project
 * root) as well as to this process's own stdout/stderr.
 *
 * M1 (task-21 review round 1): this used to run `npm start` (`next
 * start`), which prints "`next start` does not work with `output:
 * standalone`" and falls back to serving the ordinary (non-standalone)
 * build -- so the suite never actually exercised the standalone artifact
 * the Dockerfile ships. It now runs `node .next/standalone/server.js`
 * directly, the same entry point `docker-entrypoint.sh` runs in the
 * shipped image, after copying `public` and `.next/static` into the
 * standalone directory exactly as the Dockerfile's runner stage does
 * (`.next/standalone` on its own has neither -- see
 * https://nextjs.org/docs/app/api-reference/config/next-config-js/output).
 *
 * Why a wrapper script instead of shell redirection in the command string:
 * `npm run build && node .next/standalone/server.js > file 2>&1` is a
 * landmine across the two shells this project runs under (`cmd.exe` in
 * this Windows sandbox, `/bin/sh` in CI's ubuntu-latest) -- redirection
 * binds differently to `&&` chains in each, and the goal here is
 * portability, not cleverness.
 *
 * Why the log file exists at all: the journey test's first step is
 * "request a magic link, follow it from the console mailer" (see
 * src/server/mailer.ts's ConsoleMailer, used because SMTP_URL is
 * deliberately left unset for this suite -- see playwright.config.ts).
 * ConsoleMailer writes the sign-in link with a plain `console.log`, which
 * lands in *this* process's stdout when spawned this way. The test reads
 * it back from the log file (see tests/e2e/helpers.ts's
 * `waitForMagicLinkUrl`) rather than querying the database directly, so
 * the suite exercises the same path a real instructor's inbox would.
 */
import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import { cp, rm } from "node:fs/promises";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// Kept in sync with tests/e2e/env.ts's E2E_SERVER_LOG, which computes the
// same path from process.cwd() rather than importing this file -- this
// file's `main()` call below has a side effect (it starts a real server)
// that must never fire just because something wants the path constant.
const logPath = path.join(root, ".e2e-server.log");

const log = createWriteStream(logPath, { flags: "w" });

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd: root,
      shell: process.platform === "win32",
      stdio: ["ignore", "pipe", "pipe"],
      env: process.env,
    });
    child.stdout.on("data", (chunk) => {
      log.write(chunk);
      process.stdout.write(chunk);
    });
    child.stderr.on("data", (chunk) => {
      log.write(chunk);
      process.stderr.write(chunk);
    });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`"${cmd} ${args.join(" ")}" exited with code ${code}`));
    });
  });
}

const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";

async function main() {
  // PGLITE_DIR is only ever set here (by playwright.config.ts) when
  // DATABASE_URL is absent -- see tests/e2e/env.ts's PGLITE_E2E_DIR. Wipe
  // it before every run so the journey test always starts from a known,
  // empty database, then let `npm run db:migrate` (src/db/migrate.ts)
  // recreate it fresh. A real DATABASE_URL (CI's own Postgres service)
  // needs no such wipe -- that service starts fresh with every CI run.
  if (process.env.PGLITE_DIR) {
    await rm(process.env.PGLITE_DIR, { recursive: true, force: true });
  }
  await run(npmCmd, ["run", "db:migrate"]);
  await run(npmCmd, ["run", "build"]);

  // `.next/standalone` on its own has neither `public/` nor
  // `.next/static/` -- Next's docs say to copy both in by hand, and the
  // Dockerfile's runner stage does exactly this (see its COPY block for
  // `.next/static` and `public`). Mirrored here so this suite runs
  // against the same artifact shape the image ships, not a partial one
  // that happens to serve HTML but 404s on every static asset.
  const standaloneDir = path.join(root, ".next", "standalone");
  await cp(path.join(root, "public"), path.join(standaloneDir, "public"), { recursive: true });
  await cp(
    path.join(root, ".next", "static"),
    path.join(standaloneDir, ".next", "static"),
    { recursive: true },
  );

  // Deliberately not awaited to completion before returning -- the
  // standalone server runs until Playwright kills this process, and that
  // is the whole point: it needs to keep serving for the rest of the
  // test run. `node .next/standalone/server.js` is the same entry point
  // `docker-entrypoint.sh` runs in the shipped image (M1, task-21 review
  // round 1) -- `npm start` (`next start`) does not work with `output:
  // standalone` and silently falls back to a non-standalone server,
  // which is what this suite ran against before this fix.
  await run("node", [path.join(standaloneDir, "server.js")]);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
