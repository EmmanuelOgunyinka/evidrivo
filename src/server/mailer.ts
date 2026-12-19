import nodemailer from "nodemailer";
import { isProductionDeployment } from "@/runtime-env";
import { log } from "./log";

export interface Mailer {
  send(to: string, subject: string, body: string): Promise<void>;
}

class ConsoleMailer implements Mailer {
  async send(to: string, subject: string, body: string): Promise<void> {
    // Development only. The body contains a sign-in link, so this must never
    // run in an environment where logs are shipped anywhere.
    log("info", "mail.console", { to, subject });
    console.log(`\n--- mail to ${to} ---\n${subject}\n\n${body}\n---\n`);
  }
}

class SmtpMailer implements Mailer {
  private readonly transport = nodemailer.createTransport(process.env.SMTP_URL);

  async send(to: string, subject: string, body: string): Promise<void> {
    await this.transport.sendMail({
      from: process.env.MAIL_FROM ?? "evidrivo@example.edu",
      to, subject, text: body,
    });
    log("info", "mail.sent", { to, subject });
  }
}

export function getMailer(): Mailer {
  if (process.env.SMTP_URL) return new SmtpMailer();

  // I3: ConsoleMailer's body is a sign-in link (a live, unexpired token
  // good for 15 minutes) plus the recipient address, written straight to
  // stdout with console.log -- bypassing the logger's redactor entirely.
  // That's fine for local development, where nothing ships the console
  // anywhere. In production, a deploy that set DATABASE_URL but forgot
  // SMTP_URL would otherwise silently start streaming valid session
  // tokens into whatever aggregates the logs. Refuse outright instead.
  //
  // See src/runtime-env.ts for why this checks isProductionDeployment()
  // rather than a plain `process.env.NODE_ENV === "production"`: the
  // latter folds to `true` unconditionally in any `next build` output,
  // which would make ConsoleMailer permanently unreachable in the built
  // app tests/e2e's journey.spec.ts and a11y.spec.ts both require (both
  // read the sign-in link back from its stdout output).
  if (isProductionDeployment()) {
    throw new Error("SMTP_URL is not set");
  }

  return new ConsoleMailer();
}
