import { describe, it, expect } from "vitest";
import { formatCalendarDate, parseCalendarDate } from "@/server/dates";

/**
 * Covers M3: an <input type="date"> value must round-trip through
 * storage and display as the same calendar date, regardless of the
 * server process's local timezone. Both functions pin to UTC
 * explicitly, so this test proves the round-trip without needing to
 * fake the process timezone.
 */
describe("calendar date round-trip", () => {
  it("formats a parsed calendar date as the exact day the instructor picked", () => {
    expect(formatCalendarDate(parseCalendarDate("2026-12-18"))).toBe("December 18, 2026");
  });

  it("round-trips a date near a month boundary", () => {
    expect(formatCalendarDate(parseCalendarDate("2027-01-01"))).toBe("January 1, 2027");
  });

  it("parses to UTC midnight, not local midnight", () => {
    const parsed = parseCalendarDate("2026-12-18");
    expect(parsed.getUTCFullYear()).toBe(2026);
    expect(parsed.getUTCMonth()).toBe(11);
    expect(parsed.getUTCDate()).toBe(18);
    expect(parsed.getUTCHours()).toBe(0);
  });
});
