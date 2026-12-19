import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  test: {
    environment: "node",
    globals: false,
    setupFiles: ["./tests/setup/no-network.ts"],
    // Vitest's own guidance is to turn isolation off for speed. Pinned on
    // deliberately: integration tests share one real database (a real
    // Postgres service in CI, or the process's PGlite instance locally),
    // and each file's `beforeAll` truncates shared tables via
    // `db.delete(...)`. Turning isolation off collapses every test file
    // into one module registry, which would let one file's truncation
    // race a concurrently running file's fixtures.
    isolate: true,
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          include: ["tests/unit/**/*.test.ts"],
        },
      },
      {
        extends: true,
        test: {
          name: "integration",
          include: ["tests/integration/**/*.test.ts"],
          // All integration files share one database. Running them in
          // parallel would let one file's fixture-truncating `beforeAll`
          // race another file's concurrently running assertions -- keep
          // unit tests parallel (the default) and force this project to
          // run its files one at a time.
          fileParallelism: false,
        },
      },
    ],
  },
  resolve: {
    alias: { "@": path.resolve(__dirname, "./src") },
  },
});
