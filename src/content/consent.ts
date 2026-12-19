import { CONSENT_V1 } from "./consent-v1";
import { CONSENT_V2 } from "./consent-v2";

export const CURRENT_CONSENT_VERSION = CONSENT_V2.version;
export type ConsentContent = typeof CONSENT_V1 | typeof CONSENT_V2;

/** Render exactly the document recorded on the checkpoint. */
export function getConsentContent(version: string): ConsentContent {
  if (version === CONSENT_V1.version) return CONSENT_V1;
  if (version === CONSENT_V2.version) return CONSENT_V2;
  throw new Error("unsupported consent version");
}
