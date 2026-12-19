import { afterEach, expect, it, vi } from "vitest";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { db } from "@/db/client";
import { checkAndRecordThrottleHit } from "@/server/auth";

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it("encodes throttle timestamps before passing them to postgres-js", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-10T12:50:11.050Z"));
  // Keep the production Drizzle adapter; replace only its network boundary.
  // PGlite accepts raw Dates, hiding the postgres-js wire encoding failure.
  const client = postgres("postgres://localhost/unused");
  const productionDb = drizzle(client);
  let parameters: unknown[] = [];
  vi.spyOn(client, "unsafe").mockImplementation((_query, params) => {
    parameters = [...(params ?? [])];
    return {
      values: async () => [["email:faculty@example.edu", "2026-10-10T12:50:11.050Z", 1]],
    } as unknown as ReturnType<typeof client.unsafe>;
  });
  vi.spyOn(db, "insert").mockImplementation(productionDb.insert.bind(productionDb));

  try {
    expect(await checkAndRecordThrottleHit("email:faculty@example.edu", 15 * 60 * 1000)).toBe(1);
    expect(parameters).toEqual([
      "email:faculty@example.edu", "2026-10-10T12:50:11.050Z", 1,
      "2026-10-10T12:35:11.050Z", "2026-10-10T12:50:11.050Z",
      "2026-10-10T12:35:11.050Z",
    ]);
  } finally {
    await client.end();
  }
});
