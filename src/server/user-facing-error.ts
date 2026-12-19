/**
 * An error thrown from `src/server/checkpoints.ts` (or similar) can be a
 * genuine, safe-to-show validation message written for an instructor
 * filling out a form (an objectives count, a too-short question) -- or
 * it can be an existence/ownership check failing ("question not
 * found", "checkpoint not found", "course not found"). Those two
 * categories must never be told apart by the text a user sees in a
 * `role="alert"`, or the message itself becomes an oracle for whether a
 * resource exists or belongs to someone else (I5).
 *
 * This is an ALLOWLIST of the first category. Anything not on it --
 * known or not, existence-revealing or just unanticipated -- maps to
 * the same generic message. Extend this list only with messages an
 * instructor can act on from their own input, never with an
 * existence/ownership/state-conflict message.
 */
const SAFE_MESSAGES = new Set<string>([
  "a question needs at least 10 characters",
  "a checkpoint needs one to three objectives",
  "a course needs an end date",
  "a checkpoint needs exactly three questions",
  "every question must be approved before publishing",
  // I1: both thrown by `submitResponses` (src/server/participants.ts)
  // against a student's own typed text -- an answer's length and
  // emptiness are things a student can see and fix themselves, exactly
  // like the instructor-facing messages above. Neither reveals anything
  // about whether a resource exists or belongs to someone else.
  "an answer cannot be empty",
  "an answer cannot be longer than 4000 characters",
]);

const GENERIC_MESSAGE = "Something went wrong. Please try again.";

export function toUserFacingMessage(error: unknown): string {
  if (error instanceof Error && SAFE_MESSAGES.has(error.message)) {
    return error.message;
  }
  return GENERIC_MESSAGE;
}
