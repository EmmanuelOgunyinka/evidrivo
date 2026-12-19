import * as fs from "node:fs";
import { E2E_SERVER_LOG } from "./env";

/** A unique, obviously-fake institutional address for one test run. */
export function uniqueEmail(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.edu`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * "Follow it from the console mailer": polls the server's stdout log
 * (written by scripts/e2e-server.mjs, which is what ConsoleMailer's plain
 * `console.log` ends up in -- see src/server/mailer.ts) for the most
 * recent "mail to <email>" block, and extracts the /verify?token=... URL
 * from its body. This reads the same text a developer watching the
 * terminal would see, rather than reaching into the database for the raw
 * token.
 */
export async function waitForMagicLinkUrl(email: string, timeoutMs = 20_000): Promise<string> {
  const marker = `--- mail to ${email} ---`;
  const deadline = Date.now() + timeoutMs;
  let lastContentLength = -1;

  while (Date.now() < deadline) {
    if (fs.existsSync(E2E_SERVER_LOG)) {
      const content = fs.readFileSync(E2E_SERVER_LOG, "utf8");
      lastContentLength = content.length;
      const idx = content.lastIndexOf(marker);
      if (idx !== -1) {
        const chunk = content.slice(idx, idx + 2000);
        const match = /https?:\/\/\S*\/verify\?token=\S+/.exec(chunk);
        if (match) return match[0];
      }
    }
    await sleep(200);
  }

  throw new Error(
    `Timed out after ${timeoutMs}ms waiting for a magic-link email to ${email} in ` +
      `${E2E_SERVER_LOG} (log currently ${lastContentLength} bytes). Is the console mailer ` +
      "still the active mailer for this run (SMTP_URL must stay unset in playwright.config.ts)?",
  );
}

/** The completion-code alphabet from src/server/participants.ts, minus ambiguous characters. */
export const COMPLETION_CODE_PATTERN = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/;
