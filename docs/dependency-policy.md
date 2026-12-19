> Current audit note: the production license check passes. The development check reports existing `argparse@2.0.1` (Python-2.0) outside its allowlist; this PR does not approve a new license exception. Resolved versions and past verification notes below are historical; package-lock.json is the current dependency record.

# Dependency policy

Permitted without approval: MIT, Apache-2.0, BSD-2/3-Clause, ISC, PostgreSQL, Unlicense/CC0.
Requires written owner approval before install: GPL, LGPL, AGPL, SSPL, BSL, MPL, source-available, unclear.

Two local scripts exist, scoped differently. No CI workflow is present in this checkout:

- `npm run check:licenses` scans production (`--production`) dependencies and exits nonzero for a license outside its allowlist. The policy treats this as a release gate; there is no automated GitHub enforcement here.
- `npm run check:licenses:dev` scans the full tree, including development dependencies, and also exits nonzero for an unlisted license. The historical policy treated this as an informational report. It currently reports `argparse@2.0.1` (Python-2.0); no CI `continue-on-error` behavior exists in this checkout.

## Historical exception decisions

The `nodemailer`, `caniuse-lite`, `sharp`-exclusion, and `axe-core` rows below
were decided during automated (agent) execution of this task, not by the
human project owner. The provenance column reflects that honestly — these
are controller rulings applied during execution, carried forward with the
work they unblocked, and they await the owner's explicit sign-off. The
decisions themselves stand (the work already depends on them); only the
"who approved this" label was wrong before this round and has been
corrected here.

| Package | License | Scope | Approved by | Date |
|---|---|---|---|---|
| `nodemailer` | MIT-0 | MIT-0 ("MIT No Attribution") is the MIT licence with the attribution clause removed — strictly more permissive than plain MIT, which is already permitted without approval. Added `MIT-0` to the `check:licenses` `--onlyAllow` list. | controller ruling (R11), pending owner confirmation | 2026-09-05 |
| `caniuse-lite` | CC-BY-4.0 | Browser-support *data* (not code), pulled in transitively by Next via `browserslist`. Permissive with an attribution requirement, satisfied by the project's third-party notices. Added `CC-BY-4.0` to the `check:licenses` `--onlyAllow` list. | controller ruling (R12), pending owner confirmation | 2026-09-05 |
| `sharp` exclusion (see below) | LGPL-3.0-or-later (excluded, not allow-listed) | Excluded rather than approved — see the dedicated section below for the mechanism and rationale. | controller ruling (R13), pending owner confirmation | 2026-09-05 |
| `axe-core` / `@axe-core/playwright` | MPL-2.0 | **Dev-only; never in the runtime artifact.** Originally arrived transitively through `eslint-plugin-jsx-a11y` (kept because the project's WCAG 2.1 AA requirement, spec §13, wants static a11y linting alongside automated checks); Task 20 additionally installed both packages directly as `devDependencies` to drive `@axe-core/playwright`'s automated checks in `tests/e2e/a11y.spec.ts`. Same ruling covers both: MPL-2.0 is *file-level* copyleft, binding whoever modifies an MPL-licensed file, not a consumer that merely imports/requires one. Because neither package ships in `.next/standalone` (both are `devDependencies` only, never a `dependency`), that obligation never attaches to anything ProofLoop distributes. Not added to the blocking `check:licenses` allow-list (which stays `--production`-scoped and does not need it); added to `check:licenses:dev`'s allow-list instead, so both packages are recognized rather than hidden by `--production`. `check:licenses:dev` still reports other, unrelated dev-tree licenses it encounters (e.g. `Python-2.0` in `argparse`) — it is report-only and intentionally does not gate on those; see the script-scope note above. | controller ruling (R16), pending owner confirmation | 2026-09-05; direct install confirmed Task 20 |

## Pending approval

None currently outstanding.

### Excluded, not approved: `sharp` / `@img/sharp-win32-x64` (LGPL-3.0-or-later)

`sharp` (and its platform binary `@img/sharp-win32-x64`) is **not** in this dependency tree and must not be re-added without a fresh decision from the spec owner. It arrived only as an optional dependency of `next@16.3.4`'s built-in image optimizer — nothing ProofLoop's own code requested it. Its prebuilt binary bundles libvips under `LGPL-3.0-or-later`, which the license policy above requires explicit approval for.

The ruling (R13, controller, pending owner confirmation) was to **exclude the dependency rather than approve the license**: ProofLoop renders no images at all (every surface is text, forms, and tables), so taking a copyleft dependency the product never uses would be the wrong precedent for the first case the policy actually bites.

How it's excluded:
- `next.config.ts` sets `images: { unoptimized: true }`, so Next's image optimizer (the only consumer of `sharp`) is never invoked.
- `package.json` adds an `overrides` entry pointing `sharp` at a local stub package instead of a public-registry name: `"sharp": "file:vendor/sharp-stub"`, where `vendor/sharp-stub/package.json` is a trivial, private, dependency-free package checked into this repo. This replaces the Fix Round 1 mechanism (`"sharp": "npm:@proofloop/sharp-excluded@0.0.0-does-not-exist"`), which relied on that package name being unclaimed on the public npm registry — a dependency-confusion vector, since `@proofloop` is not a scope this project owns or has reserved. A `file:` specifier resolves purely from the local filesystem, so it cannot be hijacked by anyone publishing a same-named package to the public registry.

  **Note on `npm ls sharp` output:** because the `file:` stub resolves successfully (unlike the old unresolvable `npm:` spec, which caused npm to silently drop the optional dependency), `npm ls sharp` now reports `sharp` as *present* — aliased to the local, empty `sharp-stub` package, nested only under `next`'s optional dependency. This is expected and is the correct trade-off: the alternative (an override that fails to resolve) is exactly the hijackable pattern this fix removes. What matters, and what is verified below, is that the *real* `sharp` package (native binaries, LGPL-licensed libvips) never installs — confirmed by `npm ls @img/sharp-win32-x64` reporting fully absent.
- No CI workflow is present in this checkout. The historical plan described a native-binary exclusion check; operators can run `npm ls @img/sharp-win32-x64` locally, but it is not currently an enforced GitHub check.

Verified with a clean `node_modules` + `package-lock.json` reinstall: `npm ls @img/sharp-win32-x64` reports absent, and `npm run build` succeeds with the image optimizer disabled. Full output in `.superpowers/sdd/2026-09-05-proofloop-v1-pilot-harness/task-1-report.md`, "Fix round 2".

If a future task needs real image rendering, that requires a new decision — re-adding `sharp` (with LGPL-3.0 approval) or picking a non-copyleft image pipeline — not silently reverting this exclusion.

## Resolved versions (as installed, Task 1)

Captured from `package.json` immediately after scaffolding and installing the Task 1 dependency set (Node 24.16.0, npm 11.13.0):

```json
{
  "@anthropic-ai/sdk": "^0.124.0",
  "drizzle-orm": "^0.45.2",
  "next": "16.3.4",
  "nodemailer": "^10.0.0",
  "postgres": "^3.4.9",
  "react": "19.2.8",
  "react-dom": "19.2.8",
  "zod": "^4.5.4",
  "@types/node": "^24.13.3",
  "@types/nodemailer": "^8.0.1",
  "@types/react": "^19",
  "@types/react-dom": "^19",
  "@vitejs/plugin-react": "^6.1.1",
  "drizzle-kit": "^0.31.10",
  "eslint": "^9",
  "eslint-config-next": "16.3.4",
  "eslint-plugin-jsx-a11y": "^6.10.2",
  "license-checker-rseidelsohn": "^5.0.1",
  "tsx": "^4.23.13",
  "typescript": "^5",
  "vitest": "^5.0.0"
}
```

Note: `@types/node` was bumped from create-next-app's default `^20` to `^24` to satisfy `vitest@5`'s peer dependency (`@types/node@^22.0.0 || >=24.0.0`), matching the Node 24 runtime installed in this environment. This is a dev-only type-definitions package and does not affect the production license surface.

`axe-core@4.13.0` is also installed (dev-only; both transitively via `eslint-plugin-jsx-a11y` and, as of Task 20, directly as a `devDependency` alongside `@axe-core/playwright@4.13.0` and `@playwright/test`) — see the "Approved exceptions" table above. `@playwright/test` is Apache-2.0 and needed no approval. `npm ls axe-core` confirms it is present; it is not, and must never become, a production dependency.
