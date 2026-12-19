# syntax=docker/dockerfile:1
#
# Multi-stage build for ProofLoop. Three stages:
#
#   deps    -- installs the full dependency tree (incl. devDependencies:
#              the build needs `typescript` for next.config.ts, and this
#              stage doubles as the source for the two runtime packages
#              the migration entrypoint needs -- see the runner stage).
#   builder -- runs `next build`. next.config.ts sets `output: "standalone"`
#              and this app has no `next/font/google` usage (see
#              src/app/layout.tsx), so this stage needs neither a database
#              nor network access to anything other than the npm registry
#              (already fetched by the deps stage).
#   runner  -- the deployed image: Next's self-contained standalone server
#              plus, additively, the two packages and two files the
#              migration step needs that standalone output does not carry
#              (see the comment above that COPY block), and `vendor/` so
#              the standalone output's own `sharp` symlink (the
#              dependency-policy override -- see the comment above that
#              COPY block) resolves instead of dangling. Runs as a
#              non-root user and never contains a devDependency.
#
# `docker build` was NOT run against this file -- Docker Desktop is broken
# in this sandbox (pre-existing, unrelated to this project). Every piece
# that can be verified without Docker was verified outside a container
# instead; see task-21-report.md for exactly what that covered and what
# remains unproven.

FROM node:22-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
# `package.json`'s "overrides": { "sharp": "file:vendor/sharp-stub" }
# (see docs/dependency-policy.md) is a local `file:` dependency and must
# be present on disk before `npm ci` tries to resolve it.
COPY vendor ./vendor
RUN npm ci

FROM node:22-slim AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/vendor ./vendor
COPY . .
RUN npm run build

FROM node:22-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000

# Next's own standalone output: a self-sufficient server.js plus only the
# node_modules its server bundle actually needs (Turbopack inlines
# pure-JS dependencies like drizzle-orm and postgres directly into the
# compiled route chunks, so they do not appear here as separate packages
# -- @electric-sql/pglite is the one exception, kept external by
# `serverExternalPackages` in next.config.ts because it loads its own
# .wasm file from a real on-disk path at runtime).
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public

# I1 (task-21 review round 1): `.next/standalone/node_modules/sharp` is a
# symlink, not a copy -- Next's file-tracer preserves the `sharp` ->
# `vendor/sharp-stub` override (docs/dependency-policy.md) as a symlink
# rather than inlining the stub's contents. Verified locally (no working
# Docker daemon here; see task-21-report.md) with a real `npm run build`:
# the resulting `.next/standalone/node_modules/sharp` is an *absolute*
# symlink resolving to `<project-root>/vendor/sharp-stub`, not a relative
# one. Every stage in this Dockerfile shares `WORKDIR /app`, so npm
# resolves that absolute path the same way inside the image as it does on
# a local checkout at `/app/vendor/sharp-stub` -- meaning this COPY,
# landing vendor/ at exactly that path, is what makes the symlink resolve
# instead of dangling. Without it the link points at nothing in the
# shipped image; that is harmless today only because `images.unoptimized:
# true` (next.config.ts) keeps Next's image optimizer -- the only caller
# of `require("sharp")` -- from ever loading it, and nothing enforces
# that staying true.
COPY --from=builder /app/vendor ./vendor

# Additive to the above, for the migration step the entrypoint runs before
# the server starts (src/db/migrate.ts, invoked directly -- see
# docker-entrypoint.sh for why not `npm run db:migrate`). That script is
# never bundled by `next build` (it isn't part of the route tree Turbopack
# traces), so its two real dependencies -- both already plain
# "dependencies" in package.json, never devDependencies -- are added
# explicitly rather than copying the whole (dev-dependency-laden)
# `deps` node_modules over the standalone output. This is also why the
# migration step runs via Node's built-in TypeScript type-stripping
# instead of `tsx`: pulling in a devDependency here would otherwise mean
# either shipping the entire dev tree (defeating the "axe-core and
# eslint-plugin-jsx-a11y never reach the runtime artifact" reasoning in
# docs/dependency-policy.md) or hand-picking tsx's own transitive
# dependencies, which is exactly the kind of unverifiable-without-Docker
# fragility this task asks to avoid.
COPY --from=deps /app/node_modules/drizzle-orm ./node_modules/drizzle-orm
COPY --from=deps /app/node_modules/postgres ./node_modules/postgres
COPY --from=builder /app/src/db/migrate.ts ./src/db/migrate.ts
COPY --from=builder /app/src/db/migrations ./src/db/migrations

COPY docker-entrypoint.sh ./docker-entrypoint.sh
RUN chmod +x ./docker-entrypoint.sh \
  && mkdir -p .next/cache \
  && chown -R node:node /app

# node:22-slim's official image already defines a non-root `node` user
# (uid/gid 1000) -- no separate useradd/groupadd needed.
USER node

EXPOSE 3000
ENTRYPOINT ["./docker-entrypoint.sh"]
CMD ["node", "server.js"]
