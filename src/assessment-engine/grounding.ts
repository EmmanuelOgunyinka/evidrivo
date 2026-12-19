/**
 * Normalization applied to both sides before the substring check.
 *
 * Deliberately conservative: it forgives differences a text pipeline
 * introduces (Unicode composition, smart quotes, dash style, whitespace
 * runs) and forgives nothing a human or a model would introduce
 * (different words, different capitalisation, dropped negations).
 */
export function normalizeForGrounding(text: string): string {
  return text
    .normalize("NFC")
    .replace(/[‘’‚‛′]/g, "'")
    .replace(/[“”„‟″]/g, '"')
    .replace(/[‐-―−]/g, "-")
    .replace(/[  -   　]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Returns the excerpt when it is a verbatim substring of the response
 * after normalization, and null otherwise. A null result means the card
 * must fall back to showing the raw response — never a paraphrase.
 */
export function groundExcerpt(excerpt: string, responseText: string): string | null {
  const needle = normalizeForGrounding(excerpt);
  if (needle.length === 0) return null;

  const haystack = normalizeForGrounding(responseText);
  if (needle.length > haystack.length) return null;

  const idx = haystack.indexOf(needle);
  return idx === -1 ? null : haystack.slice(idx, idx + needle.length);
}
