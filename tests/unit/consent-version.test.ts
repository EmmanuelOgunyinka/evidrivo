import { describe, expect, it } from "vitest";
import { CURRENT_CONSENT_VERSION, getConsentContent } from "@/content/consent";
import { CONSENT_V1 } from "@/content/consent-v1";

describe("consent document versions", () => {
  it("preserves existing checkpoint wording and brands new checkpoints Evidrivo", () => {
    expect(getConsentContent("v1")).toBe(CONSENT_V1);
    expect(CONSENT_V1.purpose.body).toContain("ProofLoop");
    const current = getConsentContent(CURRENT_CONSENT_VERSION);
    expect(current.version).toBe("v2");
    expect(current.purpose.body).toContain("Evidrivo");
    expect(current.retention.body).toBe(CONSENT_V1.retention.body);
  });

  it("refuses to display a different document for an unknown recorded version", () => {
    expect(() => getConsentContent("unknown")).toThrow("unsupported consent version");
  });
});
