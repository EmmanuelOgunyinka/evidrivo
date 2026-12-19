#!/usr/bin/env node
// Measures WCAG 2.x contrast for the semantic color pairs documented in
// DESIGN.md. Exit code 1 if any pair is below its required ratio.
// Usage: node scripts/contrast-check.mjs [--markdown]
const hex = (h) => h.replace("#", "").match(/../g).map((x) => parseInt(x, 16) / 255);
const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const lum = (h) => { const [r, g, b] = hex(h).map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

// [foreground, background, required, description]
export const PAIRS = [
  // Text
  ["#142e38", "#ffffff", 4.5, "text-primary on surface"],
  ["#142e38", "#f8faf8", 4.5, "text-primary on canvas"],
  ["#142e38", "#edf4ee", 4.5, "text-primary on surface-selected"],
  ["#475b61", "#ffffff", 4.5, "text-secondary on surface"],
  ["#475b61", "#f8faf8", 4.5, "text-secondary on canvas"],
  ["#475b61", "#f3f7f4", 4.5, "text-secondary on surface-sunken"],
  ["#475b61", "#edf4ee", 4.5, "text-secondary on surface-selected"],
  ["#175f51", "#ffffff", 4.5, "text-link / text-brand on surface"],
  ["#175f51", "#f8faf8", 4.5, "text-link / text-brand on canvas"],
  // Actions
  ["#ffffff", "#176858", 4.5, "action-primary text on action-primary"],
  ["#ffffff", "#0f5246", 4.5, "action-primary text on action-primary-hover"],
  ["#142e38", "#ffffff", 4.5, "action-secondary text on action-secondary"],
  ["#5e6f74", "#eef1ef", 4.5, "action-disabled text on action-disabled"],
  ["#a3262a", "#ffffff", 4.5, "action-destructive text on surface (account/data deletion only)"],
  // Borders and non-text UI (WCAG 1.4.11, 3:1)
  ["#7b8d88", "#ffffff", 3, "border-control (inputs, selects, checkboxes) on surface"],
  ["#7b8d88", "#f8faf8", 3, "border-control on canvas"],
  ["#176858", "#ffffff", 3, "border-selected / selected-item outline on surface"],
  ["#2f7f6e", "#ffffff", 3, "focus-ring on surface"],
  ["#2f7f6e", "#f8faf8", 3, "focus-ring on canvas"],
  ["#2f7f6e", "#f3f7f4", 3, "focus-ring on surface-sunken"],
  // Provenance
  ["#4b3f8f", "#f3f1fa", 4.5, "provenance-ai text on provenance-ai surface"],
  ["#4b3f8f", "#ffffff", 4.5, "provenance-ai text on surface"],
  ["#6c5fb0", "#ffffff", 3, "provenance-ai border (dashed) on surface"],
  ["#6c5fb0", "#f3f1fa", 3, "provenance-ai border on its surface"],
  ["#175f51", "#e8f3ed", 4.5, "provenance-instructor text on its surface"],
  ["#176858", "#ffffff", 3, "provenance-instructor border (solid) on surface"],
  // Evidence statuses (always icon + text label)
  ["#175f51", "#e8f3ed", 4.5, "status-sufficient text on its surface"],
  ["#1f5378", "#e9f1f8", 4.5, "status-mixed text on its surface"],
  ["#7a4b0c", "#fbf2e2", 4.5, "status-insufficient text on its surface"],
  ["#3e4f55", "#eef1f0", 4.5, "status-review-required text on its surface"],
  ["#176858", "#ffffff", 3, "status-sufficient border/marker on surface"],
  ["#2b6a98", "#ffffff", 3, "status-mixed border/marker on surface"],
  ["#a1650f", "#ffffff", 3, "status-insufficient border/marker on surface"],
  ["#6b7c80", "#ffffff", 3, "status-review-required border/marker on surface"],
  // Review states
  ["#175f51", "#e8f3ed", 4.5, "state-confirmed text on its surface"],
  ["#3e4f55", "#eef1f0", 4.5, "state-unreviewed text on its surface"],
  ["#4a4f57", "#f1f1f3", 4.5, "state-rejected text on its surface"],
  // Feedback
  ["#a3262a", "#fdf0f0", 4.5, "feedback-error text on its surface (system errors only)"],
  ["#a3262a", "#ffffff", 3, "feedback-error border on surface"],
  ["#175f51", "#e8f3ed", 4.5, "feedback-success text on its surface"],
  // Charts (marks vs. surface, 3:1)
  ["#176858", "#ffffff", 3, "chart-1 sufficient"],
  ["#2b6a98", "#ffffff", 3, "chart-2 mixed"],
  ["#a1650f", "#ffffff", 3, "chart-3 insufficient"],
  ["#6b7c80", "#ffffff", 3, "chart-4 review required"],
  ["#475b61", "#ffffff", 4.5, "chart axis/label text"],
];

// Historical values replaced by this change, kept for the report.
export const LEGACY = [
  ["#576b71", "#ffffff", 4.5, "legacy --pl-color-muted on white"],
  ["#576b71", "#f6f9f6", 4.5, "legacy muted on member card #f6f9f6"],
  ["#d9e3df", "#ffffff", 3, "legacy --pl-color-border as control border"],
  ["#d9e3df", "#f6f9f6", 3, "legacy border on member card"],
  ["#398d7c", "#ffffff", 3, "legacy focus ring #398d7c"],
  ["#ffffff", "#74a89c", 4.5, "legacy disabled primary button (accent at 0.6 opacity on white)"],
];

const md = process.argv.includes("--markdown");
let failed = 0;
const rows = (list, label) => {
  if (md) console.log(`\n| ${label} | Foreground | Background | Ratio | Needs | Result |\n|---|---|---|---|---|---|`);
  else console.log(`\n${label}`);
  for (const [fg, bg, need, desc] of list) {
    const r = ratio(fg, bg);
    const ok = r >= need;
    if (!ok && list === PAIRS) failed += 1;
    if (md) console.log(`| ${desc} | \`${fg}\` | \`${bg}\` | ${r.toFixed(2)}:1 | ${need}:1 | ${ok ? "Pass" : "Fail"} |`);
    else console.log(`${ok ? "PASS" : "FAIL"} ${r.toFixed(2).padStart(6)}:1 (need ${need}) ${fg} on ${bg}  ${desc}`);
  }
};
rows(PAIRS, "Semantic tokens");
rows(LEGACY, "Legacy values (before)");
if (failed) { console.error(`\n${failed} pair(s) below requirement`); process.exit(1); }
