import { describe, expect, it } from "vitest";
import { isAllowedNetworkHost } from "../setup/no-network";

describe("no-network test guard", () => {
  it("rejects a fetch aimed at a real external host instead of making the request", async () => {
    await expect(fetch("https://api.anthropic.com/v1/messages")).rejects.toThrow(
      /network access blocked in tests/i,
    );
  });

  it("rejects a bare hostname passed as a URL object too", async () => {
    await expect(fetch(new URL("https://example.com/webhook"))).rejects.toThrow(
      /network access blocked in tests/i,
    );
  });

  it("allowlists only loopback hosts", () => {
    expect(isAllowedNetworkHost("localhost")).toBe(true);
    expect(isAllowedNetworkHost("127.0.0.1")).toBe(true);
    expect(isAllowedNetworkHost("api.anthropic.com")).toBe(false);
    expect(isAllowedNetworkHost("example.com")).toBe(false);
  });
});
