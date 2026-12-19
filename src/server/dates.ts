/**
 * M3: an `<input type="date">` posts a plain "YYYY-MM-DD" calendar date
 * with no timezone. `new Date("2026-12-18")` parses that as UTC
 * midnight, which is correct and deterministic -- but the previous
 * display code then called `.toLocaleDateString()` on the resulting
 * Date, which formats in the *server's local* timezone. On a
 * US-timezone server that converts 2026-12-18T00:00:00Z back to
 * "December 17, 2026" -- the instructor sees the day before the one
 * they picked. Storage was never the bug; display was reading the
 * timestamp back in the wrong timezone.
 *
 * The fix keeps both ends pinned to UTC explicitly, so the calendar date
 * round-trips correctly regardless of the server's local timezone.
 */
export function parseCalendarDate(raw: string): Date {
  const [year, month, day] = raw.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

export function formatCalendarDate(date: Date): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(date);
}
