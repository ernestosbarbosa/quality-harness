import Anthropic from "@anthropic-ai/sdk";
import type { LlmClient, LlmRequest, LlmResponse } from "./client.js";

export function anthropicClient(options: { apiKey: string; model: string }): LlmClient {
  const sdk = new Anthropic({ apiKey: options.apiKey });
  return {
    name: "anthropic",
    async complete(request: LlmRequest): Promise<LlmResponse> {
      const message = await sdk.messages.create({
        model: options.model,
        max_tokens: request.maxTokens ?? 400,
        system: request.system,
        messages: [{ role: "user", content: request.user }],
      });
      const text = message.content
        .filter((block): block is Anthropic.TextBlock => block.type === "text")
        .map((block) => block.text)
        .join("");
      return {
        text,
        model: message.model,
        inputTokens: message.usage.input_tokens,
        outputTokens: message.usage.output_tokens,
      };
    },
  };
}
