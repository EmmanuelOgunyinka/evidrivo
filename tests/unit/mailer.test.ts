import { describe, it, expect, vi, afterEach } from "vitest";

/**
 * Covers I3: ConsoleMailer writes the full mail body -- a live, unexpired
 * sign-in token plus the recipient address -- straight to stdout via
 * console.log, bypassing the logger's redactor. That's fine for local
 * development, but a production deploy that forgot to set SMTP_URL must
 * never fall back to it silently.
 */
describe("getMailer production guard", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("throws when SMTP_URL is absent and NODE_ENV is production", async () => {
    vi.resetModules();
    vi.stubEnv("SMTP_URL", undefined);
    vi.stubEnv("NODE_ENV", "production");

    const { getMailer } = await import("@/server/mailer");
    expect(() => getMailer()).toThrow("SMTP_URL is not set");
  });

  it("still falls back to ConsoleMailer outside production", async () => {
    vi.resetModules();
    vi.stubEnv("SMTP_URL", undefined);
    vi.stubEnv("NODE_ENV", "test");

    const { getMailer } = await import("@/server/mailer");
    expect(() => getMailer()).not.toThrow();
  });

  it("uses SmtpMailer when SMTP_URL is set, even in production", async () => {
    vi.resetModules();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("SMTP_URL", "smtp://user:pass@localhost:1025");

    const { getMailer } = await import("@/server/mailer");
    expect(() => getMailer()).not.toThrow();
  });
});
