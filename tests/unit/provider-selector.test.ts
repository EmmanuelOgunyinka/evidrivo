import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeModelProvider } from "@/providers/fake";

async function freshProvidersModule() {
  vi.resetModules();
  return import("@/providers/index");
}

describe("provider selector", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("selects the fake provider when PROOFLOOP_FAKE_PROVIDER=1", async () => {
    vi.stubEnv("PROOFLOOP_FAKE_PROVIDER", "1");
    vi.stubEnv("NODE_ENV", "test");
    const { getProvider } = await freshProvidersModule();
    // Import fresh too: vi.resetModules() gives `index.ts` a new copy of
    // `fake.ts`, whose `FakeModelProvider` is a distinct class object from
    // the one this file imported statically before any reset ran.
    const { FakeModelProvider: FreshFakeModelProvider } = await import("@/providers/fake");
    expect(getProvider()).toBeInstanceOf(FreshFakeModelProvider);
  });

  it("selects the real provider otherwise", async () => {
    vi.stubEnv("PROOFLOOP_FAKE_PROVIDER", "");
    vi.stubEnv("NODE_ENV", "test");
    const { getProvider } = await freshProvidersModule();
    const { AnthropicModelProvider } = await import("@/providers/anthropic");
    expect(getProvider()).toBeInstanceOf(AnthropicModelProvider);
  });

  it("throws if getProvider() would select the fake provider in production", async () => {
    vi.stubEnv("PROOFLOOP_FAKE_PROVIDER", "1");
    vi.stubEnv("NODE_ENV", "production");
    const { getProvider } = await freshProvidersModule();
    expect(() => getProvider()).toThrow(/production/i);
  });

  it("does not throw for the real provider in production", async () => {
    vi.stubEnv("PROOFLOOP_FAKE_PROVIDER", "");
    vi.stubEnv("NODE_ENV", "production");
    const { getProvider } = await freshProvidersModule();
    const { AnthropicModelProvider } = await import("@/providers/anthropic");
    expect(getProvider()).toBeInstanceOf(AnthropicModelProvider);
  });

  it("__setProvider throws in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const { __setProvider } = await freshProvidersModule();
    expect(() => __setProvider(new FakeModelProvider())).toThrow(/production/i);
  });

  it("__setProvider works outside production and getProvider returns what was set", async () => {
    vi.stubEnv("NODE_ENV", "test");
    const { __setProvider, getProvider } = await freshProvidersModule();
    const fake = new FakeModelProvider();
    __setProvider(fake);
    expect(getProvider()).toBe(fake);
  });

  it("throws if a fake provider cached under a non-production env survives an env flip to production, without re-importing (module-cache bypass regression)", async () => {
    vi.stubEnv("PROOFLOOP_FAKE_PROVIDER", "1");
    vi.stubEnv("NODE_ENV", "test");
    const { getProvider } = await freshProvidersModule();

    // Populate the cache with the fake under a non-production env.
    const cachedFake = getProvider();
    expect(cachedFake).toBeDefined();

    // Flip to production WITHOUT re-importing the module -- this is the
    // exact scenario the regression allowed: `if (cached) return cached;`
    // ran before the production assertion, so a cached fake survived an
    // in-process environment flip with no throw.
    vi.stubEnv("NODE_ENV", "production");
    expect(() => getProvider()).toThrow(/production/i);
  });

  it("throws if a fake provider set via __setProvider survives an env flip to production (shared-cache regression)", async () => {
    vi.stubEnv("NODE_ENV", "test");
    const { __setProvider, getProvider } = await freshProvidersModule();
    const { FakeModelProvider: FreshFakeModelProvider } = await import("@/providers/fake");
    __setProvider(new FreshFakeModelProvider());

    vi.stubEnv("NODE_ENV", "production");
    expect(() => getProvider()).toThrow(/production/i);
  });

  it("enables auto-clustering on the fake provider only when PROOFLOOP_FAKE_PROVIDER_AUTO_CLUSTER=1", async () => {
    vi.stubEnv("PROOFLOOP_FAKE_PROVIDER", "1");
    vi.stubEnv("PROOFLOOP_FAKE_PROVIDER_AUTO_CLUSTER", "1");
    vi.stubEnv("NODE_ENV", "test");
    const { getProvider } = await freshProvidersModule();
    const provider = getProvider();
    // An unscripted fake would normally throw -- auto-clustering being on
    // is what lets this resolve instead.
    const result = await provider.clusterResponses({
      questionText: "q", objectiveText: "o",
      responses: [{ id: "r1", text: "a" }, { id: "r2", text: "b" }],
    });
    expect(result.value.clusters).not.toEqual([]);
  });

  it("does not enable auto-clustering when the flag is unset (unscripted fake still throws)", async () => {
    vi.stubEnv("PROOFLOOP_FAKE_PROVIDER", "1");
    vi.stubEnv("PROOFLOOP_FAKE_PROVIDER_AUTO_CLUSTER", "");
    vi.stubEnv("NODE_ENV", "test");
    const { getProvider } = await freshProvidersModule();
    const provider = getProvider();
    await expect(
      provider.clusterResponses({ questionText: "q", objectiveText: "o", responses: [{ id: "r1", text: "a" }] }),
    ).rejects.toThrow(/scriptClusters/);
  });

  it("caches the same instance across calls", async () => {
    vi.stubEnv("PROOFLOOP_FAKE_PROVIDER", "1");
    vi.stubEnv("NODE_ENV", "test");
    const { getProvider } = await freshProvidersModule();
    const first = getProvider();
    const second = getProvider();
    expect(second).toBe(first);
  });
});
