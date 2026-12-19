import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type {
  Message, MessageCreateParamsNonStreaming, TextBlock,
} from "@anthropic-ai/sdk/resources/messages/messages";
import type { z } from "zod";
import type {
  ClusterRequest, DraftQuestionsRequest, ModelProvider, ProviderCall,
} from "@/assessment-engine/provider";
import {
  CLUSTERING_SYSTEM_PROMPT, RawClusterSetSchema, buildClusteringUserMessage,
} from "@/assessment-engine/policies/clustering";
import {
  DraftQuestionsSchema, QUESTION_SYSTEM_PROMPT, buildQuestionUserMessage,
  type DraftQuestions,
} from "@/assessment-engine/policies/questions";
import type { RawClusterSet } from "@/assessment-engine/types";

/**
 * Thrown when the model produced a response but it cannot be turned into
 * valid structured output: a schema-boundary miss (the model wrote an
 * excerpt or label longer than the policy's stated cap), truncated JSON
 * from hitting `max_tokens` mid-object, or any other content the strict
 * parser rejects.
 *
 * This is deterministic — reissuing the identical request produces the
 * same failure — so it is NOT retryable the way a network or rate-limit
 * error is. Callers (the Task 11 job runner) must check `retryable` rather
 * than treating every thrown error the same way.
 */
export class ProviderOutputError extends Error {
  readonly retryable = false as const;

  /**
   * The response's `stop_reason`, when known. `"max_tokens"` means the
   * fix is raising the token budget or splitting the batch, not retrying;
   * a validation failure with `stop_reason: "end_turn"` means the model
   * simply produced output outside the policy's stated bounds.
   */
  readonly stopReason: string | null;

  constructor(message: string, options: { cause?: unknown; stopReason: string | null }) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "ProviderOutputError";
    this.stopReason = options.stopReason;
  }
}

interface WithResponseResult<T> {
  data: T;
  response: Response;
  request_id: string | null | undefined;
  workspace_id: string | null | undefined;
}

/**
 * The slice of the Anthropic SDK client this provider actually calls.
 * A real `Anthropic` instance satisfies this structurally with no cast —
 * `messages.create(...)` returns an `APIPromise<Message>`, which has a
 * `.withResponse()` method matching this shape exactly. Tests can supply a
 * minimal mock typed against the same SDK parameter and return shapes
 * instead of casting the client through `any`/`never`.
 */
export interface AnthropicLikeClient {
  messages: {
    create(
      params: MessageCreateParamsNonStreaming,
    ): { withResponse(): Promise<WithResponseResult<Message>> };
  };
}

interface Options {
  client?: AnthropicLikeClient;
  modelId?: string;
}

// A 100-response clustering call is large input and a structured output of a
// few thousand tokens. 16000 keeps it under the SDK's non-streaming timeout.
const MAX_TOKENS = 16000;

export class AnthropicModelProvider implements ModelProvider {
  private readonly client: AnthropicLikeClient;
  private readonly modelId: string;

  constructor(options: Options = {}) {
    this.client = options.client ?? new Anthropic();
    this.modelId = options.modelId ?? process.env.PROOFLOOP_MODEL_ID ?? "claude-opus-5";
  }

  async clusterResponses(req: ClusterRequest): Promise<ProviderCall<RawClusterSet>> {
    return this.run(RawClusterSetSchema, CLUSTERING_SYSTEM_PROMPT, buildClusteringUserMessage(req), "cluster analysis");
  }

  async draftQuestions(req: DraftQuestionsRequest): Promise<ProviderCall<DraftQuestions>> {
    return this.run(DraftQuestionsSchema, QUESTION_SYSTEM_PROMPT, buildQuestionUserMessage(req), "question drafting");
  }

  /**
   * Runs one structured-output call and unwraps it.
   *
   * Deliberately calls `messages.create()` rather than `messages.parse()`.
   * `.parse()` returns its parsed message via an object spread
   * (`{ ...message, parsed_output }`) inside the SDK, which drops the
   * non-enumerable `_request_id` the SDK attaches to the raw message —
   * every `requestId` would silently be `null` forever. `.create()` stays
   * a genuine `APIPromise`, so `.withResponse()` reads the request id off
   * the `request-id` response header instead, which survives. The trade
   * is that we parse `output_config.format` ourselves via the format
   * object's own `.parse()` (the same function `.parse()` would have
   * called), which is also what lets us distinguish a schema/parse
   * failure (`ProviderOutputError`, not retryable) from a refusal or a
   * network error (left to propagate unchanged).
   */
  private async run<Schema extends z.ZodType>(
    schema: Schema,
    system: string,
    userMessage: string,
    what: string,
  ): Promise<ProviderCall<z.infer<Schema>>> {
    const format = zodOutputFormat(schema);
    const { data, request_id: requestId } = await this.client.messages.create({
      model: this.modelId,
      max_tokens: MAX_TOKENS,
      thinking: { type: "adaptive" },
      output_config: { format },
      system,
      messages: [{ role: "user", content: userMessage }],
    }).withResponse();

    if (data.stop_reason === "refusal") {
      throw new Error(
        `provider refused ${what}: ${data.stop_details?.explanation ?? "no explanation"}`,
      );
    }

    const textBlock = data.content.find((block): block is TextBlock => block.type === "text");
    if (!textBlock) {
      throw new ProviderOutputError(
        `provider returned no text content for ${what} (stop_reason: ${data.stop_reason ?? "unknown"})`,
        { stopReason: data.stop_reason ?? null },
      );
    }

    let value: z.infer<Schema>;
    try {
      value = format.parse(textBlock.text);
    } catch (error) {
      throw new ProviderOutputError(
        `provider returned no valid structured output for ${what} ` +
          `(stop_reason: ${data.stop_reason ?? "unknown"}): ` +
          `${error instanceof Error ? error.message : String(error)}`,
        { cause: error, stopReason: data.stop_reason ?? null },
      );
    }

    return { value, modelId: data.model, requestId: requestId ?? null };
  }
}
