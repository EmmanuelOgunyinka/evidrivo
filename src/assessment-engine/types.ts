export type ResponseId = string;

export interface StudentResponse {
  id: ResponseId;
  text: string;
}

export interface RawClusterMember {
  responseId: string;
  excerpt: string;
  confidence: number;
}

export interface RawCluster {
  label: string;
  description: string;
  members: RawClusterMember[];
}

export interface RawClusterSet {
  clusters: RawCluster[];
}

export interface ResolvedMember {
  responseId: ResponseId;
  excerpt: string;
  confidence: number;
}

export interface ResolvedCluster {
  label: string;
  description: string;
  members: ResolvedMember[];
}

export interface ResolvedMembership {
  clusters: ResolvedCluster[];
  unclustered: ResponseId[];
  invented: string[];
  duplicates: ResponseId[];
}

export type Gate = "completeness" | "grounding" | "prohibited";

export interface ValidationFailure {
  gate: Gate;
  message: string;
}

export type Result<T> =
  | { ok: true; value: T }
  | { ok: false; failure: ValidationFailure };

export const ok = <T,>(value: T): Result<T> => ({ ok: true, value });
export const fail = <T,>(gate: Gate, message: string): Result<T> => ({
  ok: false,
  failure: { gate, message },
});
