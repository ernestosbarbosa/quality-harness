// Um cliente de LLM de mentira para os testes: devolve o que o teste mandar.
import type { LlmClient, LlmRequest } from "../src/llm/client.js";
import type { BugReport } from "../src/triage/schema.js";

export function stubLlm(reply: string | ((request: LlmRequest) => string), model = "stub-model"): LlmClient & { calls: LlmRequest[] } {
  const calls: LlmRequest[] = [];
  return {
    name: "stub",
    calls,
    complete(request) {
      calls.push(request);
      const text = typeof reply === "function" ? reply(request) : reply;
      return Promise.resolve({ text, model, inputTokens: 10, outputTokens: 5 });
    },
  };
}

export const sampleReport: BugReport = {
  title: "Botão de finalizar compra não responde no Safari",
  description: "No Safari 17, ao clicar em Finalizar compra nada acontece. No Chrome funciona. Acontece para todos os clientes que testamos.",
  steps: ["Adicionar um produto ao carrinho", "Ir para o checkout", "Clicar em Finalizar compra"],
  environment: "Safari 17.4, macOS",
};

export const validReply = JSON.stringify({
  severity: "blocker",
  component: "checkout",
  rationale: "Impede a compra para todos os usuários de Safari e não há contorno.",
});
