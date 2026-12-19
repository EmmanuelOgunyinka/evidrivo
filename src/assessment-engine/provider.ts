import type { RawClusterSet, StudentResponse } from "./types";
import type { DraftQuestions } from "./policies/questions";

export interface ClusterRequest {
  questionText: string;
  objectiveText: string;
  responses: StudentResponse[];
}

export interface DraftQuestionsRequest {
  assignmentText: string;
  objectives: string[];
  rubricText: string | null;
}

export interface ProviderCall<T> {
  value: T;
  modelId: string;
  requestId: string | null;
}

/**
 * The only seam between ProofLoop and a model vendor.
 * Nothing outside `src/providers/` may import an SDK.
 */
export interface ModelProvider {
  clusterResponses(req: ClusterRequest): Promise<ProviderCall<RawClusterSet>>;
  draftQuestions(req: DraftQuestionsRequest): Promise<ProviderCall<DraftQuestions>>;
}
