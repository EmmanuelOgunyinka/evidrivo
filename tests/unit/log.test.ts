import { describe, it, expect, vi, afterEach } from "vitest";
import { log } from "@/server/log";

afterEach(() => vi.restoreAllMocks());

describe("log", () => {
  it("emits structured JSON with the event name", () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    log("info", "analysis.started", { runId: "abc" });
    const line = JSON.parse(spy.mock.calls[0][0] as string);
    expect(line.event).toBe("analysis.started");
    expect(line.runId).toBe("abc");
    expect(line.level).toBe("info");
  });

  it("redacts any field that could carry student prose", () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    log("info", "response.saved", {
      text: "The p-value is the chance the null is true",
      excerpt: "chance the null is true",
      responseText: "verbatim prose",
      assignmentText: "prose",
      draftText: "prose",
      note: "instructor prose",
      participantId: "keep-me",
    });
    const line = JSON.parse(spy.mock.calls[0][0] as string);
    expect(line.text).toBe("[redacted]");
    expect(line.excerpt).toBe("[redacted]");
    expect(line.responseText).toBe("[redacted]");
    expect(line.assignmentText).toBe("[redacted]");
    expect(line.draftText).toBe("[redacted]");
    expect(line.note).toBe("[redacted]");
    expect(line.participantId).toBe("keep-me");
  });

  it("redacts nested objects too, so a whole row cannot be logged by accident", () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    log("error", "job.failed", { row: { id: "r1", text: "student prose here" } });
    const line = JSON.parse(spy.mock.calls[0][0] as string);
    expect(line.row.text).toBe("[redacted]");
    expect(line.row.id).toBe("r1");
  });

  // C1: `redact` is an allowlist, not a blocklist. `message`, `excerpts`
  // (plural of the listed `excerpt`), and `summary` are not on any prior
  // blocklist and leaked raw model/student text past it -- this is the
  // exact chain the reviewer reproduced: a malformed-JSON `JSON.parse`
  // error embeds a snippet of raw model output, `ProviderOutputError`
  // interpolates it into `.message`, and the old blocklist let it through
  // because "message" was never added to the list.
  it("redacts an unlisted string key, 'message', 'excerpts', and 'summary', while ids, counts and booleans survive", () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    log("error", "analysis.provider_error", {
      message: 'provider returned no valid structured output: Unexpected token in JSON: "chance the null hypothesis is true"',
      excerpts: ["chance the null hypothesis is true", "assuming the null hypothesis is correct"],
      summary: "two students inverted the conditional",
      totallyUnlistedField: "some free text nobody put on any list",
      runId: "run-1",
      jobId: "job-1",
      attempts: 3,
      exhausted: false,
      retryable: true,
    });
    const line = JSON.parse(spy.mock.calls[0][0] as string);

    expect(line.message).toBe("[redacted]");
    expect(line.excerpts).toEqual(["[redacted]", "[redacted]"]);
    expect(line.summary).toBe("[redacted]");
    expect(line.totallyUnlistedField).toBe("[redacted]");

    expect(line.runId).toBe("run-1");
    expect(line.jobId).toBe("job-1");
    expect(line.attempts).toBe(3);
    expect(line.exhausted).toBe(false);
    expect(line.retryable).toBe(true);
  });

  // M6: a bare `Object.entries` on a `Date` or an `Error` is empty, so the
  // old implementation silently turned either into `{}`.
  it("serialises a Date field as an ISO string and an Error field as its class name plus a redacted message", () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    const occurredAt = new Date("2026-01-01T00:00:00.000Z");
    const err = new Error('parse failed near "verbatim student excerpt"');
    log("error", "analysis.failed", { occurredAt, err });
    const line = JSON.parse(spy.mock.calls[0][0] as string);

    expect(line.occurredAt).toBe("2026-01-01T00:00:00.000Z");
    expect(line.err.errorName).toBe("Error");
    expect(line.err.message).toBe("[redacted]");
  });

  // M7: reserved keys (`level`, `event`, `at`) must win over a same-named
  // caller field, and a value that cannot be JSON-serialised (e.g. a
  // BigInt) must not throw out of `log` -- especially since jobs.ts calls
  // this from inside a `catch` block, where an uncaught throw here would
  // abort the whole sweep loop instead of losing one line.
  it("does not let a caller field named 'level' clobber the real level, and survives an unserialisable field", () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    log("info", "job.succeeded", { level: "not-a-real-level", jobId: "job-1" });
    const line = JSON.parse(spy.mock.calls[0][0] as string);
    expect(line.level).toBe("info");
    expect(line.jobId).toBe("job-1");

    expect(() => log("error", "job.failed", { jobId: "job-2", bad: BigInt(1) })).not.toThrow();
    const secondLine = JSON.parse(spy.mock.calls[1][0] as string);
    expect(secondLine.event).toBe("log.serialization_failed");
    expect(secondLine.originalEvent).toBe("job.failed");
  });

  // F4: `redactValue`'s old fallthrough (`return value`) copied a
  // function-typed value through unchanged. A copied-through `toJSON`
  // function becomes a `toJSON` *method* on the redacted plain object it
  // lands on -- and `JSON.stringify` calls any object's own `toJSON`
  // during serialisation, regardless of how that method got there. That
  // bypasses the entire allowlist: whatever the function returns is
  // emitted verbatim.
  it("drops a toJSON() method instead of letting it bypass the redactor at serialisation time", () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    const carrier = {
      participantId: "keep-me",
      toJSON() { return "verbatim student prose smuggled out via toJSON"; },
    };
    log("info", "response.saved", { row: carrier });
    const line = JSON.parse(spy.mock.calls[0][0] as string);

    // If the bypass exists, `line.row` (or `line` itself) resolves to the
    // bare string the function returned instead of a redacted object.
    expect(typeof line.row).toBe("object");
    expect(line.row.participantId).toBe("keep-me");
    expect(line.row.toJSON).toBeUndefined();
    expect(JSON.stringify(line)).not.toContain("verbatim student prose smuggled out via toJSON");
  });
});
