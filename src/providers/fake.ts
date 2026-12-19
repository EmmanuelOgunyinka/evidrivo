import type {
  ClusterRequest, DraftQuestionsRequest, ModelProvider, ProviderCall,
} from "@/assessment-engine/provider";
import type { DraftQuestions } from "@/assessment-engine/policies/questions";
import type { RawClusterSet } from "@/assessment-engine/types";

type Call =
  | { kind: "cluster"; req: ClusterRequest }
  | { kind: "questions"; req: DraftQuestionsRequest };

const DEFAULT_QUESTIONS: DraftQuestions = {
  explainReasoning: "Explain in your own words why you chose that test.",
  diagnoseError: "A classmate says a p-value of 0.03 means there is a 3% chance the null is true. What is wrong with that, and how would you say it correctly?",
  applyChangedScenario: "Suppose the sample size were four times larger and everything else stayed the same. What would change, and why?",
};

/**
 * Task 20: a deterministic, no-network substitute for a scripted cluster
 * set -- used only by `enableAutoClustering()` below. `scriptClusters(...)`
 * requires the caller to already know every `responseId` it will be given,
 * which an in-process test can do (it creates the responses itself first),
 * but a real running server process driven purely over HTTP (an E2E run)
 * cannot: it only learns those ids once a student actually submits, and
 * there is no in-process test left to call `scriptClusters(...)` before
 * each analysis run. This derives a RawClusterSet from *this call's own*
 * `req.responses` instead of a pre-scripted value, and its excerpts are
 * grounded by construction (each is a literal prefix of that response's
 * own text, so `groundExcerpt` in src/assessment-engine/grounding.ts
 * always accepts it). It deliberately clusters every response but the
 * last (resolveMembership treats any response absent from every
 * cluster's members as unclustered) so an E2E run always has both a
 * cluster to confirm and a bucket to resolve -- never all-or-nothing.
 */
function autoCluster(req: ClusterRequest): RawClusterSet {
  const responses = [...req.responses].sort((a, b) => a.id.localeCompare(b.id));
  if (responses.length === 0) return { clusters: [] };

  const grouped = responses.length > 1 ? responses.slice(0, -1) : responses;

  return {
    clusters: [
      {
        label: "Fake-provider grouping (automated test)",
        description:
          "A deterministic grouping produced by the fake provider for automated testing. " +
          "This is not a real model judgment.",
        members: grouped.map((r) => ({
          responseId: r.id,
          excerpt: r.text.slice(0, Math.min(20, r.text.length)),
          confidence: 0.75,
        })),
      },
    ],
  };
}

export class FakeModelProvider implements ModelProvider {
  readonly calls: Call[] = [];
  private clusters: RawClusterSet | null = null;
  private questions: DraftQuestions = DEFAULT_QUESTIONS;
  private error: Error | null = null;
  private autoClusterEnabled = false;

  scriptClusters(clusters: RawClusterSet): void {
    this.clusters = clusters;
  }

  scriptQuestions(questions: DraftQuestions): void {
    this.questions = questions;
  }

  scriptError(error: Error): void {
    this.error = error;
  }

  /** See `autoCluster` above. Opt-in only; every existing caller is unaffected. */
  enableAutoClustering(): void {
    this.autoClusterEnabled = true;
  }

  async clusterResponses(req: ClusterRequest): Promise<ProviderCall<RawClusterSet>> {
    this.calls.push({ kind: "cluster", req });
    if (this.error) throw this.error;
    if (this.clusters !== null) {
      return { value: this.clusters, modelId: "fake-model", requestId: "fake-req" };
    }
    if (this.autoClusterEnabled) {
      return { value: autoCluster(req), modelId: "fake-model", requestId: "fake-req" };
    }
    throw new Error(
      "FakeModelProvider.clusterResponses called without scriptClusters(...). An unscripted " +
        "fake used to silently return an empty cluster set, which reads as \"no misconceptions " +
        "found\" instead of a test bug. Call provider.scriptClusters({ clusters: [] }) " +
        "explicitly if an empty result is what the test actually wants, or " +
        "enableAutoClustering() if a deterministic non-empty grouping is what you want instead.",
    );
  }

  async draftQuestions(req: DraftQuestionsRequest): Promise<ProviderCall<DraftQuestions>> {
    this.calls.push({ kind: "questions", req });
    if (this.error) throw this.error;
    return { value: this.questions, modelId: "fake-model", requestId: "fake-req" };
  }
}
