import { describe, it, expect } from "vitest";

describe("toolchain", () => {
  it("runs typescript under vitest", () => {
    const value: number = 1 + 1;
    expect(value).toBe(2);
  });
});
