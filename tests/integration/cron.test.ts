import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { db } from "@/db/client";
import { auditEvents, instructors, jobs } from "@/db/schema";
import { GET } from "@/app/api/cron/route";

const ORIGINAL_SECRET = process.env.CRON_SECRET;

beforeEach(async () => {
  await db.delete(instructors);
  await db.delete(auditEvents);
  await db.delete(jobs);
});

afterEach(() => {
  if (ORIGINAL_SECRET === undefined) delete process.env.CRON_SECRET;
  else process.env.CRON_SECRET = ORIGINAL_SECRET;
});

function requestWithAuth(header?: string): Request {
  const headers = new Headers();
  if (header !== undefined) headers.set("authorization", header);
  return new Request("http://localhost/api/cron", { headers });
}

describe("GET /api/cron -- bearer-token gate", () => {
  it("refuses a request with no authorization header", async () => {
    process.env.CRON_SECRET = "s3cret";
    const response = await GET(requestWithAuth());
    expect(response.status).toBe(401);
  });

  it("refuses a request with the wrong secret", async () => {
    process.env.CRON_SECRET = "s3cret";
    const response = await GET(requestWithAuth("Bearer wrong"));
    expect(response.status).toBe(401);
  });

  it("refuses every request when CRON_SECRET is empty (fails closed, never open)", async () => {
    process.env.CRON_SECRET = "";
    const response = await GET(requestWithAuth("Bearer "));
    expect(response.status).toBe(401);
  });

  it("accepts a request bearing exactly the configured secret", async () => {
    process.env.CRON_SECRET = "s3cret";
    const response = await GET(requestWithAuth("Bearer s3cret"));
    expect(response.status).toBe(200);
  });
});
