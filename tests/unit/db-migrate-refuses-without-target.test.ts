import { describe, it, expect } from "vitest";
import { execFile } from "node:child_process";
import * as path from "node:path";
import * as url from "node:url";

const __dirname = path.dirname(url.fileURLToPath(import.meta.url));
const scriptPath = path.resolve(__dirname, "../../src/db/migrate.ts");
const tsxCli = path.resolve(__dirname, "../../node_modules/tsx/dist/cli.mjs");

function run(
  env: Record<string, string | undefined>,
): Promise<{ code: number; stderr: string; stdout: string }> {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [tsxCli, scriptPath],
      { env: env as NodeJS.ProcessEnv },
      (error, stdout, stderr) => {
        const code = error && typeof error.code === "number" ? error.code : error ? 1 : 0;
        resolve({ code, stdout, stderr });
      },
    );
  });
}

/**
 * Covers I8: `npm run db:migrate` must refuse to run rather than
 * silently migrating a throwaway in-memory database and reporting
 * success while nothing persists.
 */
describe("db:migrate", () => {
  it(
    "exits non-zero and refuses to run when DATABASE_URL is absent in production",
    async () => {
      const env: Record<string, string | undefined> = { ...process.env, NODE_ENV: "production" };
      delete env.DATABASE_URL;

      const result = await run(env);

      expect(result.code).not.toBe(0);
      expect(result.stderr).toContain("No target database configured");
      expect(result.stdout).not.toContain("migrations applied");
    },
    20000,
  );
});
