import type { ModelProvider } from "@/assessment-engine/provider";
import { isProductionDeployment } from "@/runtime-env";
import { AnthropicModelProvider } from "./anthropic";
import { FakeModelProvider } from "./fake";

export { ProviderOutputError } from "./anthropic";

let cached: ModelProvider | null = null;

// See src/runtime-env.ts for why this checks isProductionDeployment()
// rather than a plain `process.env.NODE_ENV === "production"`: the
// latter folds to `true` unconditionally in any `next build` output,
// which would make PROOFLOOP_FAKE_PROVIDER permanently unusable in the
// built app tests/e2e's journey.spec.ts and a11y.spec.ts both require.
function assertNotProduction(action: string): void {
  if (isProductionDeployment()) {
    throw new Error(
      `${action} is not allowed in a production deployment. PROOFLOOP_FAKE_PROVIDER must never ` +
        "be set to \"1\" in a deployed environment (it silently reports every assignment as " +
        "having no misconceptions found), and __setProvider is test-only.",
    );
  }
}

export function getProvider(): ModelProvider {
  // Re-validate a cached fake against the *current* environment before
  // trusting the cache. Without this, a fake cached under a non-production
  // NODE_ENV survives an in-process flip to production forever, because the
  // cache check below returns early and never re-runs the selection logic
  // (and thus never re-runs assertNotProduction) again.
  if (cached instanceof FakeModelProvider) {
    assertNotProduction('PROOFLOOP_FAKE_PROVIDER="1"');
  }
  if (cached) return cached;
  if (process.env.PROOFLOOP_FAKE_PROVIDER === "1") {
    assertNotProduction('PROOFLOOP_FAKE_PROVIDER="1"');
    const fake = new FakeModelProvider();
    // Task 20: opt-in only, and only reachable at all behind the
    // PROOFLOOP_FAKE_PROVIDER="1" branch above (itself refused outside a
    // non-production NODE_ENV by assertNotProduction). See `autoCluster`
    // in src/providers/fake.ts for why a real running server process
    // (an E2E run, driven purely over HTTP) needs this instead of a
    // pre-scripted value.
    if (process.env.PROOFLOOP_FAKE_PROVIDER_AUTO_CLUSTER === "1") {
      fake.enableAutoClustering();
    }
    cached = fake;
  } else {
    cached = new AnthropicModelProvider();
  }
  return cached;
}

/** Test-only. Resets the module-level cache between suites. */
export function __setProvider(provider: ModelProvider | null): void {
  assertNotProduction("__setProvider");
  cached = provider;
}
