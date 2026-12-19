---
name: Evidrivo
description: Faculty-centered learning-evidence platform. Go beyond the answer. See the understanding.
colors:
  brand-green: "#176858"
  brand-green-deep: "#0f5246"
  brand-green-text: "#175f51"
  brand-ink: "#142e38"
  brand-offwhite: "#f8faf8"
  brand-mint: "#e8f3ed"
  text-primary: "#142e38"
  text-secondary: "#475b61"
  text-brand: "#175f51"
  text-on-action: "#ffffff"
  text-disabled: "#5e6f74"
  surface-canvas: "#f8faf8"
  surface: "#ffffff"
  surface-sunken: "#f3f7f4"
  surface-selected: "#edf4ee"
  border-subtle: "#d9e3df"
  border-control: "#7b8d88"
  border-selected: "#176858"
  focus-ring: "#2f7f6e"
  action-primary: "#176858"
  action-primary-hover: "#0f5246"
  action-secondary: "#ffffff"
  action-secondary-hover: "#edf4ee"
  action-disabled: "#eef1ef"
  action-destructive: "#a3262a"
  provenance-ai-text: "#4b3f8f"
  provenance-ai-surface: "#f3f1fa"
  provenance-ai-border: "#6c5fb0"
  provenance-instructor-text: "#175f51"
  provenance-instructor-surface: "#e8f3ed"
  provenance-instructor-border: "#176858"
  status-sufficient-text: "#175f51"
  status-sufficient-surface: "#e8f3ed"
  status-sufficient-mark: "#176858"
  status-mixed-text: "#1f5378"
  status-mixed-surface: "#e9f1f8"
  status-mixed-mark: "#2b6a98"
  status-insufficient-text: "#7a4b0c"
  status-insufficient-surface: "#fbf2e2"
  status-insufficient-mark: "#a1650f"
  status-review-text: "#3e4f55"
  status-review-surface: "#eef1f0"
  status-review-mark: "#6b7c80"
  state-unreviewed-text: "#3e4f55"
  state-unreviewed-surface: "#eef1f0"
  state-confirmed-text: "#175f51"
  state-confirmed-surface: "#e8f3ed"
  state-rejected-text: "#4a4f57"
  state-rejected-surface: "#f1f1f3"
  feedback-error-text: "#a3262a"
  feedback-error-surface: "#fdf0f0"
  chart-sufficient: "#176858"
  chart-mixed: "#2b6a98"
  chart-insufficient: "#a1650f"
  chart-review: "#6b7c80"
  chart-axis: "#475b61"
  chart-grid: "#d9e3df"
typography:
  marketing-display:
    fontFamily: "-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica, Arial, sans-serif"
    fontSize: "62px"
    fontWeight: 650
    lineHeight: 1.09
    letterSpacing: "-2.7px"
  marketing-headline:
    fontFamily: "-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica, Arial, sans-serif"
    fontSize: "44px"
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: "-1.5px"
  editorial-accent:
    fontFamily: "Georgia, Times New Roman, serif"
    fontWeight: 400
  marketing-body:
    fontFamily: "-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica, Arial, sans-serif"
    fontSize: "18px"
    fontWeight: 400
    lineHeight: 1.75
  workspace-title:
    fontFamily: "-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica, Arial, sans-serif"
    fontSize: "28px"
    fontWeight: 650
    lineHeight: 1.2
    letterSpacing: "-0.6px"
  workspace-title-compact:
    fontFamily: "-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica, Arial, sans-serif"
    fontSize: "24px"
    fontWeight: 650
    lineHeight: 1.2
    letterSpacing: "-0.4px"
  workspace-detail-title:
    fontFamily: "-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica, Arial, sans-serif"
    fontSize: "24px"
    fontWeight: 650
    lineHeight: 1.25
    letterSpacing: "-0.4px"
  workspace-section:
    fontFamily: "-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica, Arial, sans-serif"
    fontSize: "20px"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.2px"
  workspace-item-title:
    fontFamily: "-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica, Arial, sans-serif"
    fontSize: "16px"
    fontWeight: 600
    lineHeight: 1.4
  student-voice:
    fontFamily: "Georgia, Times New Roman, serif"
    fontSize: "17px"
    fontWeight: 400
    lineHeight: 1.6
  body:
    fontFamily: "-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica, Arial, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.5
  body-sm:
    fontFamily: "-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica, Arial, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica, Arial, sans-serif"
    fontSize: "13px"
    fontWeight: 600
    lineHeight: 1.4
    letterSpacing: "0.1px"
  button:
    fontFamily: "-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica, Arial, sans-serif"
    fontSize: "14px"
    fontWeight: 600
    lineHeight: 1
rounded:
  sm: "6px"
  md: "8px"
  lg: "12px"
  xl: "16px"
  pill: "999px"
spacing:
  "1": "4px"
  "2": "8px"
  "3": "12px"
  "4": "16px"
  "6": "24px"
  "8": "32px"
  "12": "48px"
  "16": "64px"
  "24": "96px"
components:
  button-primary:
    backgroundColor: "{colors.action-primary}"
    textColor: "{colors.text-on-action}"
    typography: "{typography.button}"
    rounded: "{rounded.md}"
    padding: "12px 20px"
    height: "44px"
  button-primary-hover:
    backgroundColor: "{colors.action-primary-hover}"
  button-secondary:
    backgroundColor: "{colors.action-secondary}"
    textColor: "{colors.text-primary}"
    typography: "{typography.button}"
    rounded: "{rounded.md}"
    padding: "12px 16px"
    height: "44px"
  button-secondary-hover:
    backgroundColor: "{colors.action-secondary-hover}"
  button-disabled:
    backgroundColor: "{colors.action-disabled}"
    textColor: "{colors.text-disabled}"
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text-primary}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: "10px 14px"
    height: "44px"
  workspace-card:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.lg}"
    padding: "20px"
  provenance-chip-ai:
    backgroundColor: "{colors.provenance-ai-surface}"
    textColor: "{colors.provenance-ai-text}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "2px 10px"
  provenance-chip-instructor:
    backgroundColor: "{colors.provenance-instructor-surface}"
    textColor: "{colors.provenance-instructor-text}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "2px 10px"
  status-badge:
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "2px 10px"
---

# Evidrivo design system

## Overview

**Creative north star: the annotated notebook.** An instructor reads student
reasoning the way they would read a stack of written work: the students'
words are the primary material, set in an editorial serif; everything the
software adds (groupings, excerpts, counts, controls) is quieter sans-serif
annotation in the margin. AI output is a pencilled suggestion; the
instructor's decision is ink.

Evidrivo keeps its own identity (deep green, dark ink, off-white, Georgia
accents). From the Cal.com reference it adopts the *structure*, not the
look: a strict 4px spacing scale, a small set of type steps with
negative tracking only on display sizes, 8px-radius controls at a fixed
height, 12px-radius content surfaces with hairline borders and
near-flat elevation, and restraint with accent color.

Product truths the visual system must protect:

- Faculty interpret evidence and decide. The interface never presents a
  model output as a conclusion.
- No AI-authorship scores, misconduct verdicts, or grades. Nothing is
  styled to imply them (no red "flags", no score dials, no leaderboards).
- Evidence statuses describe *the evidence in a response*, never a
  student's ability.

## Colors

All values live in `src/styles/tokens.css` as `--ev-*` custom properties.
Legacy `--pl-*` names remain and point at the semantic tokens.
`node scripts/contrast-check.mjs` measures every pair below and fails if
any drops under its threshold.

### Brand palette (preserved)

| Token | Hex | Role |
|---|---|---|
| brand-green | `#176858` | Primary action, selected state, brand mark |
| brand-green-text | `#175f51` | Green used *as text* (links, chips) |
| brand-ink | `#142e38` | Primary text, headings |
| brand-offwhite | `#f8faf8` | Page ground (canvas) |
| brand-mint | `#e8f3ed` | Instructor-decision and sufficient-status tints |

### Semantic roles

- **Text:** `text-primary` for content and headings; `text-secondary`
  (`#475b61`, 7.15:1 on white) for supporting copy. There is no lighter
  "tertiary" gray: every piece of readable text clears 4.5:1 on every
  surface it is placed on.
- **Surfaces:** `surface-canvas` (page), `surface` (cards, panels,
  inputs), `surface-sunken` (a quiet well inside a card, such as the
  excerpt panel), `surface-selected` (current list item).
- **Borders:** `border-subtle` (`#d9e3df`, 1.31:1) is decorative only:
  section dividers and the outline of cards that contain no controls.
  Anything a user must perceive to operate (inputs, selects, checkboxes,
  card edges that bound interactive content, selected items) uses
  `border-control` (`#7b8d88`, 3.50:1) or `border-selected`.
- **Actions:** one filled `action-primary` per region. Secondary actions
  are white with a `border-control` outline. `action-destructive` is used
  only for deleting accounts or data, never on student evidence.
- **Focus:** `focus-ring` (`#2f7f6e`) 3px outline, 4px offset (2px inside
  dense lists), 4.4:1 or better on every surface.

### Provenance: AI-assisted vs instructor decision

The single most important distinction in the faculty workspace.

| | AI suggestion | Instructor decision |
|---|---|---|
| Text label (always shown) | "AI suggestion", "AI-selected excerpt", "AI grouping confidence" | "Instructor decision", "Instructor label", "Moved by instructor" |
| Icon | Dotted-circle glyph (drawn SVG) | Check-in-circle glyph (drawn SVG) |
| Border | **Dashed** 1px `provenance-ai-border` | **Solid** 1px `provenance-instructor-border` |
| Tint | `provenance-ai-surface` (cool violet) | `provenance-instructor-surface` (brand mint) |

Violet is used only for provenance and carries no evaluative meaning.
The label, icon and border style each identify provenance on their own;
color is the fourth cue, never the only one.

### Evidence statuses

| Status | Icon | Text / surface / mark | Notes |
|---|---|---|---|
| Sufficient | Filled check circle | green | |
| Mixed | Half-filled circle | blue | |
| Insufficient | Empty circle with a short bar | ochre | Never red. Means "this response does not yet show the objective". |
| Review required | Circle with an ellipsis | neutral slate | Default for anything a human has not decided. |

Status badges always render icon + text. Red is reserved for system
errors and destructive account actions; it never appears on student
evidence.

### Review states (groups)

`Not yet reviewed` (neutral), `Confirmed` (mint, check icon),
`Rejected` (neutral gray, struck-circle icon). A rejection is an
instructor decision about a *grouping*, so it is not styled as an alarm.

### Charts

Series map 1:1 to evidence statuses (`chart-sufficient`, `chart-mixed`,
`chart-insufficient`, `chart-review`). Every mark is ≥3:1 against white,
and every series also carries a fill pattern and a direct text label, so
charts remain readable in grayscale. Axis and label text use
`chart-axis` (4.5:1+). Gridlines use `chart-grid` and are decorative.

### Measured contrast

Generated by `node scripts/contrast-check.mjs --markdown` (WCAG 2.x
relative luminance). Thresholds: 4.5:1 normal text, 3:1 large text,
3:1 non-text UI and meaningful graphics.

| Semantic tokens | Foreground | Background | Ratio | Needs | Result |
|---|---|---|---|---|---|
| text-primary on surface | `#142e38` | `#ffffff` | 14.21:1 | 4.5:1 | Pass |
| text-primary on canvas | `#142e38` | `#f8faf8` | 13.55:1 | 4.5:1 | Pass |
| text-primary on surface-selected | `#142e38` | `#edf4ee` | 12.71:1 | 4.5:1 | Pass |
| text-secondary on surface | `#475b61` | `#ffffff` | 7.15:1 | 4.5:1 | Pass |
| text-secondary on canvas | `#475b61` | `#f8faf8` | 6.82:1 | 4.5:1 | Pass |
| text-secondary on surface-sunken | `#475b61` | `#f3f7f4` | 6.61:1 | 4.5:1 | Pass |
| text-secondary on surface-selected | `#475b61` | `#edf4ee` | 6.39:1 | 4.5:1 | Pass |
| text-link / text-brand on surface | `#175f51` | `#ffffff` | 7.52:1 | 4.5:1 | Pass |
| text-link / text-brand on canvas | `#175f51` | `#f8faf8` | 7.17:1 | 4.5:1 | Pass |
| action-primary text on action-primary | `#ffffff` | `#176858` | 6.65:1 | 4.5:1 | Pass |
| action-primary text on action-primary-hover | `#ffffff` | `#0f5246` | 9.07:1 | 4.5:1 | Pass |
| action-secondary text on action-secondary | `#142e38` | `#ffffff` | 14.21:1 | 4.5:1 | Pass |
| action-disabled text on action-disabled | `#5e6f74` | `#eef1ef` | 4.61:1 | 4.5:1 | Pass |
| action-destructive text on surface (account/data deletion only) | `#a3262a` | `#ffffff` | 7.32:1 | 4.5:1 | Pass |
| border-control (inputs, selects, checkboxes) on surface | `#7b8d88` | `#ffffff` | 3.50:1 | 3:1 | Pass |
| border-control on canvas | `#7b8d88` | `#f8faf8` | 3.33:1 | 3:1 | Pass |
| border-selected / selected-item outline on surface | `#176858` | `#ffffff` | 6.65:1 | 3:1 | Pass |
| focus-ring on surface | `#2f7f6e` | `#ffffff` | 4.79:1 | 3:1 | Pass |
| focus-ring on canvas | `#2f7f6e` | `#f8faf8` | 4.57:1 | 3:1 | Pass |
| focus-ring on surface-sunken | `#2f7f6e` | `#f3f7f4` | 4.43:1 | 3:1 | Pass |
| provenance-ai text on provenance-ai surface | `#4b3f8f` | `#f3f1fa` | 7.80:1 | 4.5:1 | Pass |
| provenance-ai text on surface | `#4b3f8f` | `#ffffff` | 8.73:1 | 4.5:1 | Pass |
| provenance-ai border (dashed) on surface | `#6c5fb0` | `#ffffff` | 5.38:1 | 3:1 | Pass |
| provenance-ai border on its surface | `#6c5fb0` | `#f3f1fa` | 4.81:1 | 3:1 | Pass |
| provenance-instructor text on its surface | `#175f51` | `#e8f3ed` | 6.62:1 | 4.5:1 | Pass |
| provenance-instructor border (solid) on surface | `#176858` | `#ffffff` | 6.65:1 | 3:1 | Pass |
| status-sufficient text on its surface | `#175f51` | `#e8f3ed` | 6.62:1 | 4.5:1 | Pass |
| status-mixed text on its surface | `#1f5378` | `#e9f1f8` | 7.17:1 | 4.5:1 | Pass |
| status-insufficient text on its surface | `#7a4b0c` | `#fbf2e2` | 6.66:1 | 4.5:1 | Pass |
| status-review-required text on its surface | `#3e4f55` | `#eef1f0` | 7.53:1 | 4.5:1 | Pass |
| status-sufficient border/marker on surface | `#176858` | `#ffffff` | 6.65:1 | 3:1 | Pass |
| status-mixed border/marker on surface | `#2b6a98` | `#ffffff` | 5.80:1 | 3:1 | Pass |
| status-insufficient border/marker on surface | `#a1650f` | `#ffffff` | 4.79:1 | 3:1 | Pass |
| status-review-required border/marker on surface | `#6b7c80` | `#ffffff` | 4.36:1 | 3:1 | Pass |
| state-confirmed text on its surface | `#175f51` | `#e8f3ed` | 6.62:1 | 4.5:1 | Pass |
| state-unreviewed text on its surface | `#3e4f55` | `#eef1f0` | 7.53:1 | 4.5:1 | Pass |
| state-rejected text on its surface | `#4a4f57` | `#f1f1f3` | 7.31:1 | 4.5:1 | Pass |
| feedback-error text on its surface (system errors only) | `#a3262a` | `#fdf0f0` | 6.59:1 | 4.5:1 | Pass |
| feedback-error border on surface | `#a3262a` | `#ffffff` | 7.32:1 | 3:1 | Pass |
| feedback-success text on its surface | `#175f51` | `#e8f3ed` | 6.62:1 | 4.5:1 | Pass |
| chart-1 sufficient | `#176858` | `#ffffff` | 6.65:1 | 3:1 | Pass |
| chart-2 mixed | `#2b6a98` | `#ffffff` | 5.80:1 | 3:1 | Pass |
| chart-3 insufficient | `#a1650f` | `#ffffff` | 4.79:1 | 3:1 | Pass |
| chart-4 review required | `#6b7c80` | `#ffffff` | 4.36:1 | 3:1 | Pass |
| chart axis/label text | `#475b61` | `#ffffff` | 7.15:1 | 4.5:1 | Pass |

| Legacy values (before) | Foreground | Background | Ratio | Needs | Result |
|---|---|---|---|---|---|
| legacy --pl-color-muted on white | `#576b71` | `#ffffff` | 5.60:1 | 4.5:1 | Pass |
| legacy muted on member card #f6f9f6 | `#576b71` | `#f6f9f6` | 5.28:1 | 4.5:1 | Pass |
| legacy --pl-color-border as control border | `#d9e3df` | `#ffffff` | 1.31:1 | 3:1 | Fail |
| legacy border on member card | `#d9e3df` | `#f6f9f6` | 1.24:1 | 3:1 | Fail |
| legacy focus ring #398d7c | `#398d7c` | `#ffffff` | 3.98:1 | 3:1 | Pass |
| legacy disabled primary button (accent at 0.6 opacity on white) | `#ffffff` | `#74a89c` | 2.68:1 | 4.5:1 | Fail |

Disabled controls are exempt from WCAG 1.4.3, but the disabled token
still clears 4.5:1 so the reason a control is unavailable stays readable.

## Typography

One sans-serif system stack for interface and structure; Georgia for
editorial voice. No webfonts are loaded (the Docker build is sealed; see
`src/app/layout.tsx`).

### Marketing pages (Persuade)

| Role | Size / weight / line-height / tracking |
|---|---|
| Display (hero h1) | clamp(42px, 4.3vw, 62px) / 650 / 1.09 / -2.7px (mobile -1.8px) |
| Headline (section h2) | clamp(34px, 3vw, 44px) / 600 / 1.15 / -1.5px |
| Editorial accent | Georgia italic 400 inside headings, `brand-green-text` |
| Lead | 18px / 400 / 1.75, max 500px measure |
| Body | 16px / 400 / 1.75 |
| Small print | 14px minimum for anything a visitor must read; illustrative mock-ups may go smaller only inside a clearly labelled "Illustrative example" frame |

### Faculty workspaces (Operate)

| Role | Size / weight / line-height / tracking |
|---|---|
| Page title (h1) | 28px / 650 / 1.2 / -0.6px (24px under 760px) |
| Detail title (selected item's h2) | 24px / 650 / 1.25 / -0.4px (20px under 760px) |
| Section title (h2) | 20px / 600 / 1.3 / -0.2px |
| Item title (h3, list labels) | 16px / 600 / 1.4 |
| Student voice | Georgia 17px / 400 / 1.6, max 70ch |
| Body | 16px / 400 / 1.5 |
| Body small | 14px / 400 / 1.5 |
| Label | 13px / 600 / 1.4 / +0.1px |

Rules: negative tracking only at 20px and above. Weight steps are 400 /
600 / 650; no 700+ in workspaces. Numerals in counts and tables use
`font-variant-numeric: tabular-nums`. Student-authored text is the only
long-form serif in a workspace, which makes "whose words are these"
legible at a glance.

## Layout

- 4px base unit. Steps: 4, 8, 12, 16, 24, 32, 48, 64, 96.
- Content max width 1240px, 24px gutters (20px under 760px).
- Breakpoints: 760px (single column, stacked navigation), 1000px
  (tablet tightening). The responsive test suite covers 320–1440px.

### Marketing

Section rhythm 92–96px vertical (55px mobile). Hero is a two-column
split collapsing at 760px. 3-up step grids → 1-up. One tinted panel
(`#edf3ed`, 16px radius, 54px padding) per page at most.

### Faculty workspaces

- Workspace ground is white `surface` today (shared faculty layout);
  `surface-sunken` wells group overview material, and white cards with
  `border-control` edges hold interactive content. `surface-canvas`
  off-white is the marketing ground.
- Master/detail at ≥1000px: a 300px sticky list column plus a detail
  column; single column below 1000px.
- Group related controls 8px apart, separate groups by 24px, sections
  by 32–48px. Put more space above a heading than below it.
- Decisions sit *above* the material they act on (actions before the
  list of responses), so they are discoverable without scrolling past
  every response.
- Every screen has a way back (breadcrumb/back link) and states where
  the user is in the task (progress text, not only a bar).

## Elevation & Depth

Near-flat. Hierarchy comes from surface tint and hairline borders, not
shadow.

| Level | Treatment | Use |
|---|---|---|
| Flat | No border, no shadow | Page sections, canvas |
| Hairline | 1px `border-subtle` | Read-only cards, dividers |
| Interactive | 1px `border-control` | Cards that contain controls, inputs |
| Raised | `0 1px 2px rgba(20,46,56,.06)` | Selected list item, sticky panels |
| Overlay | `0 4px 12px rgba(20,46,56,.10)` | Menus and popovers only |

No glass, no glow, no hard offset shadows.

## Shapes

- `rounded.md` 8px: buttons, inputs, selects, list items.
- `rounded.lg` 12px: workspace cards and panels.
- `rounded.xl` 16px: marketing panels and preview frames. Nothing larger.
- `rounded.pill`: chips and status badges only.
- No one-sided accent bars on rounded boxes; use a full border, a tint,
  or a leading icon.

## Components

### Buttons

44px minimum height (touch-target policy, stricter than the 40px
reference). Primary: filled green, white 14px/600 text, darkens to
`action-primary-hover` on hover. Secondary: white, `border-control`
outline, `action-secondary-hover` tint on hover. Disabled:
`action-disabled` fill, `text-disabled` text, no opacity fade (fading
drops contrast unpredictably). Pending buttons keep their width and
change their label to a present participle ("Confirming…").
`aria-disabled` buttons that stay focusable also explain why, via
`aria-describedby`.

### Inputs and selects

44px, white, 1px `border-control`, 8px radius, 10px 14px padding;
focus uses the global focus ring. Labels sit above, 13–14px/600.

### Provenance chip

Pill, 13px/600 label, leading 14px SVG icon. AI variant: dashed border,
violet tint. Instructor variant: solid border, mint tint. Always
includes the words "AI" or "Instructor".

### Status badge

Pill, icon + text, colors from the matching status token set.

### Response card (faculty review)

White card, `border-control` edge, 12px radius, 20px padding. Order:
response number → student text (serif, excerpt highlighted inline with
a `<mark>` in `provenance-ai-surface` and a dashed underline) →
annotation row (AI excerpt chip, AI grouping confidence with "not a
measure of understanding" hint, "Moved by instructor" chip when
relevant) → move control. Student text is never truncated without an
explicit "Show full response" control.

### Mutation feedback bar

One `role="status"` region per workspace screen. It is present (visually
hidden) from first render and becomes a visible bar, fixed to the bottom
of the viewport (white `surface`, `border-selected` edge,
`--ev-shadow-overlay`, 12px radius, max 720px), once a mutation reports.
Messages name what changed and where it went. Reversible moves offer
"Undo move"; every message can be dismissed. Identical consecutive
messages are cleared and re-set so they are announced again.

### Confirming consequential actions

Actions that discard an AI grouping or remove a cluster (reject, merge)
open an inline confirmation in place, never a modal. It states the
consequence in plain words: what moves, what returns to "Not yet
reviewed", and whether it can be undone. Its confirm button is the
region's single primary action; the cancel option names what is kept
("Keep cluster", "Keep separate"). Frequent reversible actions (moving a
response) commit directly and pair with Undo instead.

### Focus after mutations

Pending controls use `aria-disabled` (never `disabled` while focused).
After a mutation resolves, focus moves to a stable heading with
`tabIndex={-1}` near the work: the selected item's heading after a
decision, the list heading after a move, the section heading after
finishing.

### States every workspace screen ships

- **Loading:** a skeleton of the real layout plus a polite live text
  ("Loading responses…").
- **Empty:** says what is empty, why, and the next action.
- **Error:** names the problem in plain language, what is safe (nothing
  was changed), and a recovery action (retry, or a link back).
- **Pending mutation:** control disabled with a participle label; the
  result announced in a polite live region.

## Do's and Don'ts

**Do**

- Label every AI-produced element as AI, every human decision as the
  instructor's, in words.
- Keep instructor controls visible before the material they act on.
- Use the serif only for student-authored text and editorial accents.
- Run `node scripts/contrast-check.mjs` after any color change.
- Separate marketing and workspace rules: persuasion may be expressive;
  a workspace stays precise and calm.

**Don't**

- Don't use red, warning icons, or alarm styling on student evidence.
- Don't show AI confidence as a score, gauge, or ranking of students.
- Don't communicate status, provenance, or selection through color alone.
- Don't use `border-subtle` for anything a user must see to operate.
- Don't fade text or controls with opacity to signal secondary or
  disabled; use the tokens.
- Don't add eyebrows/kickers above workspace headings, gradient text,
  or decorative shadows.
- Don't invent student evidence in mock-ups presented as real; label
  examples "Illustrative example".
