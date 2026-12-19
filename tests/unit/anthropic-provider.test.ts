import { describe, expect, it, vi } from "vitest";
import type { AnthropicLikeClient } from "@/providers/anthropic";
import { AnthropicModelProvider, ProviderOutputError } from "@/providers/anthropic";
import {
  CLUSTERING_SYSTEM_PROMPT, buildClusteringUserMessage,
} from "@/assessment-engine/policies/clustering";
import {
  QUESTION_SYSTEM_PROMPT, buildQuestionUserMessage,
} from "@/assessment-engine/policies/questions";

// Every type below is derived from `AnthropicLikeClient` itself, never from
// a direct `@anthropic-ai/sdk` import — only src/providers/ may import the
// vendor SDK. Deriving through the provider's own client interface still
// ties the mock to the SDK's real parameter and return shapes: a provider
// change that stops sending `system`, or that mishandles `output_config`,
// shows up here as a real type error, not just a missed assertion.
type CreateFn = AnthropicLikeClient["messages"]["create"];
type CreateResult = ReturnType<CreateFn>;
type WithResponseResult = Awaited<ReturnType<CreateResult["withResponse"]>>;
type ProviderMessage = WithResponseResult["data"];

function fixtureMessage(overrides: Partial<{
  content: ProviderMessage["content"];
  model: string;
  stopReason: ProviderMessage["stop_reason"];
  stopDetails: ProviderMessage["stop_details"];
}> = {}): ProviderMessage {
  return {
    id: "msg_01",
    container: null,
    content: overrides.content ?? [{ type: "text", text: "{}", citations: null }],
    model: overrides.model ?? "claude-opus-5",
    role: "assistant",
    stop_reason: overrides.stopReason ?? "end_turn",
    stop_details: overrides.stopDetails ?? null,
    stop_sequence: null,
    type: "message",
    usage: {
      cache_creation: null,
      cache_creation_input_tokens: null,
      cache_read_input_tokens: null,
      inference_geo: null,
      input_tokens: 10,
      output_tokens: 10,
      output_tokens_details: null,
      server_tool_use: null,
      service_tier: null,
    },
  };
}

/**
 * Builds a client whose `create` never attaches `_request_id` (enumerable
 * or otherwise) to the returned message — the real SDK's `_request_id` is
 * non-enumerable and gets dropped by `.parse()`'s object spread, so a mock
 * that reproduced it as a plain enumerable field would hide that defect
 * (see F1). Here the request id can only reach the caller through the
 * `request_id` field `withResponse()` reads off the response header,
 * exactly like the real `APIPromise`.
 */
function mockClient(message: ProviderMessage, requestId: string | null = "req_abc") {
  const create = vi.fn<CreateFn>(() => ({
    withResponse: () => Promise.resolve({
      data: message,
      response: new Response(null, requestId ? { headers: { "request-id": requestId } } : undefined),
      request_id: requestId,
      workspace_id: null,
    }),
  }));
  const client: AnthropicLikeClient = { messages: { create } };
  return { client, create };
}

const NONCE_PATTERN = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
const normalizeNonce = (text: string) => text.replace(NONCE_PATTERN, "<nonce>");

describe("AnthropicModelProvider", () => {
  it("returns parsed clusters, the model id used, and the request id read from the response header", async () => {
    const message = fixtureMessage({
      content: [{
        type: "text",
        citations: null,
        text: JSON.stringify({
          clusters: [
            {
              label: "Inverts the conditional",
              description: "Reads the p-value as the probability the null is true.",
              members: [{ responseId: "r1", excerpt: "x", confidence: 0.9 }],
            },
          ],
        }),
      }],
    });
    const { client } = mockClient(message, "req_abc");
    const provider = new AnthropicModelProvider({ client, modelId: "claude-opus-5" });

    const result = await provider.clusterResponses({
      questionText: "q", objectiveText: "o",
      responses: [{ id: "r1", text: "t" }],
    });

    expect(result.value.clusters).toHaveLength(1);
    expect(result.modelId).toBe("claude-opus-5");
    expect(result.requestId).toBe("req_abc");
  });

  it("returns a null requestId when the response carries no request-id header", async () => {
    const message = fixtureMessage({ content: [{ type: "text", citations: null, text: JSON.stringify({ clusters: [] }) }] });
    const { client } = mockClient(message, null);
    const provider = new AnthropicModelProvider({ client, modelId: "claude-opus-5" });

    const result = await provider.clusterResponses({ questionText: "q", objectiveText: "o", responses: [] });
    expect(result.requestId).toBeNull();
  });

  it("sends the clustering system prompt, the built user message, and adaptive thinking with no budget_tokens", async () => {
    const message = fixtureMessage({ content: [{ type: "text", citations: null, text: JSON.stringify({ clusters: [] }) }] });
    const { client, create } = mockClient(message);
    const provider = new AnthropicModelProvider({ client, modelId: "claude-opus-5" });

    const req = { questionText: "q", objectiveText: "o", responses: [{ id: "r1", text: "t" }] };
    await provider.clusterResponses(req);

    expect(create).toHaveBeenCalledTimes(1);
    const args = create.mock.calls[0][0];

    expect(args.model).toBe("claude-opus-5");
    expect(args.system).toBe(CLUSTERING_SYSTEM_PROMPT);
    expect(args.messages).toHaveLength(1);
    expect(args.messages[0].role).toBe("user");
    expect(normalizeNonce(args.messages[0].content as string)).toBe(
      normalizeNonce(buildClusteringUserMessage(req)),
    );
    expect(typeof args.max_tokens).toBe("number");
    expect(args.max_tokens).toBeGreaterThan(0);
    expect(args.thinking).toEqual({ type: "adaptive" });
    expect(args).not.toHaveProperty("budget_tokens");
    expect(args.thinking).not.toHaveProperty("budget_tokens");
    expect(args.output_config).toHaveProperty("format");

    // The bound format really is the clustering schema: a well-formed
    // question payload must not satisfy it.
    expect(() => (args.output_config?.format as unknown as { parse(s: string): unknown }).parse(
      JSON.stringify({ explainReasoning: "x", diagnoseError: "y", applyChangedScenario: "z" }),
    )).toThrow();
  });

  it("throws a ProviderOutputError, not a plain error, when structured output fails validation", async () => {
    // Simulates the live truncation route: stop_reason "max_tokens" cutting
    // the JSON off mid-object. This must never be confused with a network
    // error -- it is deterministic and retrying it changes nothing.
    const message = fixtureMessage({
      content: [{ type: "text", citations: null, text: "{\"clusters\": [ { \"label\": " }],
      stopReason: "max_tokens",
    });
    const { client } = mockClient(message);
    const provider = new AnthropicModelProvider({ client, modelId: "claude-opus-5" });

    const promise = provider.clusterResponses({ questionText: "q", objectiveText: "o", responses: [] });
    await expect(promise).rejects.toBeInstanceOf(ProviderOutputError);
    await expect(promise).rejects.toThrow(/structured output/i);
    await expect(promise).rejects.toMatchObject({ retryable: false, stopReason: "max_tokens" });
  });

  it("throws on a refusal stop reason instead of reading content", async () => {
    const message = fixtureMessage({
      content: [],
      stopReason: "refusal",
      stopDetails: { type: "refusal", category: "general_harms", explanation: "declined" },
    });
    const { client } = mockClient(message);
    const provider = new AnthropicModelProvider({ client, modelId: "claude-opus-5" });

    await expect(
      provider.clusterResponses({ questionText: "q", objectiveText: "o", responses: [] }),
    ).rejects.toThrow(/refus/i);
  });

  it("drafts questions using the question schema and prompt, not the clustering ones", async () => {
    const message = fixtureMessage({
      content: [{
        type: "text",
        citations: null,
        text: JSON.stringify({
          explainReasoning: "Explain why you chose that test and what it assumes.",
          diagnoseError: "A classmate says the p-value is the chance the null is true. What is wrong?",
          applyChangedScenario: "Suppose the sample were four times larger. What changes?",
        }),
      }],
    });
    const { client, create } = mockClient(message);
    const provider = new AnthropicModelProvider({ client, modelId: "claude-opus-5" });

    const req = { assignmentText: "a", objectives: ["o1"], rubricText: null };
    const result = await provider.draftQuestions(req);
    expect(result.value.explainReasoning).toMatch(/Explain/);

    const args = create.mock.calls[0][0];
    expect(args.system).toBe(QUESTION_SYSTEM_PROMPT);
    expect(args.system).not.toBe(CLUSTERING_SYSTEM_PROMPT);
    expect(args.messages).toEqual([{ role: "user", content: buildQuestionUserMessage(req) }]);

    // The bound format really is the questions schema, not the clustering
    // one: a well-formed cluster set must not satisfy it, and a well-formed
    // question set must.
    const format = args.output_config?.format as unknown as { parse(s: string): unknown };
    expect(() => format.parse(JSON.stringify({ clusters: [] }))).toThrow();
    expect(format.parse(JSON.stringify({
      explainReasoning: "Explain your reasoning about the method you chose in detail.",
      diagnoseError: "A classmate misreads a 95% confidence interval as containing 95% of samples. What is wrong?",
      applyChangedScenario: "If the sample size doubled and the variance stayed fixed, what happens to the margin of error?",
    }))).toMatchObject({ explainReasoning: expect.any(String) });
  });
});
