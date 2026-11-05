// Cliente da OpenAI pela Chat Completions, o formato que a OpenAI e boa parte
// dos provedores compatíveis entendem. O teto vai em max_completion_tokens,
// que vale também para os modelos de raciocínio (max_tokens não vale).
import OpenAI from "openai";
import type { LlmClient, LlmRequest, LlmResponse } from "./client.js";

export function openaiClient(options: { apiKey: string; model: string }): LlmClient {
  const sdk = new OpenAI({ apiKey: options.apiKey });
  return {
    name: "openai",
    async complete(request: LlmRequest): Promise<LlmResponse> {
      const maxTokens = request.maxTokens ?? 400;
      const completion = await sdk.chat.completions.create({
        model: options.model,
        max_completion_tokens: maxTokens,
        messages: [
          { role: "system", content: request.system },
          { role: "user", content: request.user },
        ],
      });
      const choice = completion.choices[0];
      const text = choice?.message.content ?? "";
      // Um modelo de raciocínio pode gastar o teto inteiro pensando e não
      // escrever nada; o erro de contrato ("não é JSON") esconderia a causa.
      // Resposta cortada com texto segue para o contrato, como na Anthropic.
      if (choice?.finish_reason === "length" && text === "") {
        throw new Error(
          `A OpenAI gastou o teto de ${maxTokens} tokens sem escrever a resposta (finish_reason=length). ` +
            `Modelos de raciocínio gastam parte do teto pensando: use um modelo sem raciocínio em LLM_MODEL ou aumente o teto.`,
        );
      }
      const response: LlmResponse = { text, model: completion.model };
      if (completion.usage) {
        response.inputTokens = completion.usage.prompt_tokens;
        response.outputTokens = completion.usage.completion_tokens;
      }
      return response;
    },
  };
}
