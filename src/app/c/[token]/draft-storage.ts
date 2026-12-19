"use client";

// F5: the draft is keyed by a hash of the link token, never the raw token
// itself. The raw token is a live, unconsumed credential — storing it as a
// literal localStorage key means a shared/library machine keeps a usable
// link (and whatever the student typed) indefinitely after they leave. The
// hash is a namespacing key, not a secret: a short SHA-256 prefix is
// plenty to avoid collisions between different tokens, and it gives an
// inspector of localStorage nothing usable back toward the original link.
async function hashToken(token: string): Promise<string> {
  const bytes = new TextEncoder().encode(token);
  const digest = await window.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 16);
}

function storageKeyFor(hash: string): string {
  return `proofloop:draft:${hash}`;
}

export type DraftAnswers = Record<string, string>;

function isDraftAnswers(value: unknown): value is DraftAnswers {
  return (
    typeof value === "object" && value !== null && !Array.isArray(value)
    && Object.values(value as Record<string, unknown>).every((v) => typeof v === "string")
  );
}

/**
 * F10: a well-formed but wrong-shaped stored value (an array, a number, an
 * object with a non-string field) used to survive this cast unchecked and
 * break the form later when something called `.trim()` on a non-string.
 * Anything that isn't a plain string-to-string record falls back to an
 * empty draft instead.
 */
export async function loadDraft(token: string): Promise<DraftAnswers> {
  try {
    const hash = await hashToken(token);
    const raw = window.localStorage.getItem(storageKeyFor(hash));
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    return isDraftAnswers(parsed) ? parsed : {};
  } catch {
    // Private browsing, a disabled storage API, missing SubtleCrypto, or
    // corrupt JSON: fall back to a blank draft rather than breaking the
    // checkpoint.
    return {};
  }
}

export async function saveDraft(token: string, answers: DraftAnswers): Promise<void> {
  try {
    const hash = await hashToken(token);
    window.localStorage.setItem(storageKeyFor(hash), JSON.stringify(answers));
  } catch {
    // Best-effort only. A full quota, a blocked storage API, or missing
    // SubtleCrypto must not break typing or submission — the participant
    // just won't get a restored draft back on reload.
  }
}

/**
 * F5: called on every path out of the checkpoint form — successful
 * submission, a decline recorded after a draft was already typed (the
 * participant re-opens the same link and this time declines), and the
 * link becoming unavailable mid-flow — not only on success.
 */
export async function clearDraft(token: string): Promise<void> {
  try {
    const hash = await hashToken(token);
    window.localStorage.removeItem(storageKeyFor(hash));
  } catch {
    // See saveDraft.
  }
}
