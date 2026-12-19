import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Task 21: the Docker image (Dockerfile) copies `.next/standalone`,
  // `.next/static`, and `public` into its runtime stage rather than
  // shipping `node_modules` and the full `.next` build output. Standalone
  // output is a self-contained `server.js` plus only the production
  // dependencies actually reachable from the server bundle -- see
  // https://nextjs.org/docs/app/api-reference/config/next-config-js/output.
  output: "standalone",
  // @electric-sql/pglite (src/db/client.ts's local/E2E database driver)
  // locates its own pglite.wasm/pglite.data next to itself at runtime via
  // `new URL("./pglite.wasm", import.meta.url)`. Left to Next's own
  // server compiler, `import.meta.url` for a bundled module resolves to
  // the bundler's own chunk URL scheme, not a real `file:` URL -- Node's
  // `fs` then refuses it outright ("must be of type string or an
  // instance of Buffer or URL. Received an instance of URL"), which
  // surfaces as every PGlite query failing the moment the built app
  // (`next build && next start`) tries to run one. Listing it here keeps
  // it external to Next's server bundle -- loaded via plain Node
  // `require`/`import` at runtime instead, exactly as it already works
  // under `next dev`, Vitest, and `tsx src/db/migrate.ts` (none of which
  // bundle it either) -- so `import.meta.url` resolves to its own real
  // on-disk location and the asset lookup works. Never hit in CI's own
  // E2E job or in a real deployment (both set DATABASE_URL, which never
  // touches this driver at all), but load-bearing for a local `npm run
  // test:e2e` with no real Postgres available (see tests/e2e/env.ts's
  // PGLITE_E2E_DIR).
  serverExternalPackages: ["@electric-sql/pglite"],
  images: {
    // ProofLoop renders no images (text/forms/tables only). Disabling the
    // built-in optimizer keeps `sharp` (which bundles LGPL-3.0-or-later
    // libvips) out of the dependency tree entirely — see
    // docs/dependency-policy.md for the ruling.
    unoptimized: true,
  },
};

export default nextConfig;
