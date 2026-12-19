/**
 * Field names that are safe to log verbatim: ids, enums, counts, flags, and
 * other structural values that never carry student or instructor prose.
 *
 * This is an ALLOWLIST, not a blocklist. A blocklist of "known dangerous"
 * field names is only as good as the list of names someone remembered to
 * add -- `message`, `excerpts`, and `summary` all leaked raw model/student
 * text past an earlier blocklist-based version of this function because
 * none of them happened to be on it. Inverting the check means a new field
 * is redacted by default and must be added here deliberately before its
 * value can appear in a log line.
 *
 * Extend this list as the codebase needs -- but only with structural
 * values (ids, enum members, event/action names, driver names, and
 * similar), never with anything that might hold free text typed or
 * written by a person.
 */
const ALLOWED_STRING_KEYS = new Set([
  // Ids.
  "id", "runId", "jobId", "questionId", "participantId", "checkpointId",
  "clusterId", "instructorId", "responseId", "courseId", "objectiveId",
  "requestId",
  // Enums / structural values.
  "kind", "gate", "state", "status", "provenance", "action", "driver",
  "errorName", "stopReason", "modelId", "policyVersion", "schemaVersion",
  // Reserved log-line fields. Listed here too so a nested occurrence of the
  // same name is treated the same way as the top-level one.
  "event", "level",
  // `to` and `subject` are deliberately NOT allowlisted. Nothing calls
  // `log` with either key today, and `subject` in particular is exactly
  // the shape of field that later carries person-authored free text (an
  // email subject line). Add either back only once a real call site needs
  // it, and only after confirming that call site never passes free text.
]);

/**
 * Redacts one value found under `key`.
 *
 *   - numbers, booleans, null and undefined always pass through unchanged;
 *   - `Date` becomes an ISO string (a `Date` field's `Object.entries` is
 *     otherwise empty, silently discarding it -- see M6 in the fix-round
 *     report);
 *   - `Error` becomes its class name plus its `message`, and that message
 *     is itself redacted by this same function (recursing with the key
 *     "message", which is deliberately absent from the allowlist above) --
 *     an error thrown from deep inside a provider or validator can and
 *     does carry a quoted snippet of raw model/student output;
 *   - arrays recurse element-by-element under the same key, so an array of
 *     strings under an unlisted key (e.g. `excerpts`) is redacted the same
 *     as a single string would be;
 *   - a nested object recurses key-by-key, each field checked against the
 *     allowlist independently;
 *   - a string passes through only when `key` is on `ALLOWED_STRING_KEYS`;
 *     every other string becomes "[redacted]".
 */
function redactValue(key: string, value: unknown, depth: number): unknown {
  if (depth > 6) return "[depth-limit]";
  if (value === null || value === undefined) return value;
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error) {
    return {
      errorName: value.constructor.name,
      message: redactValue("message", value.message, depth + 1),
    };
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactValue(key, item, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [innerKey, inner] of Object.entries(value as Record<string, unknown>)) {
      out[innerKey] = redactValue(innerKey, inner, depth + 1);
    }
    return out;
  }
  if (typeof value === "string") {
    return ALLOWED_STRING_KEYS.has(key) ? value : "[redacted]";
  }
  // A function is dropped, never copied through. The old fallthrough
  // (`return value`) let a function value survive redaction unchanged --
  // and a copied-through `toJSON` function becomes a `toJSON` method on
  // the redacted plain object it ends up on, which `JSON.stringify` calls
  // during final serialisation regardless of how it got there. That
  // invokes arbitrary caller-supplied code and emits whatever it returns,
  // completely bypassing every check above it. Returning `undefined` here
  // matches how a field that was already `undefined` behaves: `JSON.
  // stringify` omits an `undefined` object property from its output.
  if (typeof value === "function") return undefined;
  return value;
}

function redact(fields: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) {
    out[key] = redactValue(key, value, 0);
  }
  return out;
}

export function log(
  level: "info" | "warn" | "error",
  event: string,
  fields: Record<string, unknown> = {},
): void {
  // Reserved keys are spread last so a caller field of the same name (e.g.
  // a stray `level` in `fields`) can never clobber the real one.
  const line = {
    ...redact(fields),
    level,
    event,
    at: new Date().toISOString(),
  };

  // `JSON.stringify` throws on a circular structure or a BigInt. This
  // function is frequently called from inside a `catch` block (see
  // jobs.ts), where an uncaught throw here would abort the caller's sweep
  // loop entirely instead of just losing one log line.
  let serialized: string;
  try {
    serialized = JSON.stringify(line);
  } catch (error) {
    serialized = JSON.stringify({
      level: "error",
      event: "log.serialization_failed",
      at: new Date().toISOString(),
      originalEvent: event,
      errorName: error instanceof Error ? error.constructor.name : "Error",
    });
  }
  console.log(serialized);
}
