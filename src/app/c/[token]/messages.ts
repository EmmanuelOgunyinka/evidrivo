/**
 * The one message shown for every way a participant link can fail to
 * open: an unknown token, an already-consumed one, or a checkpoint that's
 * been closed. Kept in its own plain module (not `actions.ts`) because a
 * `"use server"` file may only export async functions -- a string export
 * sitting alongside them there breaks the whole module's server-action
 * bundling, not just that one export.
 */
export const LINK_UNAVAILABLE_MESSAGE =
  "This link is not available. Ask your instructor for a new one.";
