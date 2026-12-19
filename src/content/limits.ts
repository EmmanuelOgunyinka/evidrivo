/**
 * I1: the single source of truth for the checkpoint answer length limit,
 * shared between the server-side enforcement (`src/server/participants.ts`)
 * and the student-facing textarea (`src/app/c/[token]/checkpoint-form.tsx`).
 *
 * Lives under `src/content/` -- not `src/server/` -- specifically so a
 * client component can import it directly: `src/server/participants.ts`
 * imports `node:crypto`, which cannot be pulled into a client bundle, so
 * the limit could not live there without either duplicating the number
 * (letting the two drift) or restructuring that module.
 *
 * A generous ceiling for a short-answer checkpoint response, not a
 * meaningful writing limit: high enough that no honest answer is ever cut
 * off, low enough that a script cannot use one "answer" to smuggle
 * megabytes into a row the model will later read.
 */
export const MAX_ANSWER_LENGTH = 4000;
