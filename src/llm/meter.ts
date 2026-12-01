// Mede o uso do modelo numa chamada da triagem, tentativa por tentativa, dê
// a chamada certo ou não. O resultado e o trace leem do mesmo medidor: uma
// resposta fora do contrato também custou, e esse custo aparece.
import type { LlmResponse } from "./client.js";

export class UsageMeter {
  attempts = 0;
  inputTokens = 0;
  outputTokens = 0;
  model: string | null = null;

  /** Conta uma tentativa antes de chamar o modelo: se a chamada falhar, ela já foi feita. */
  attempt(): void {
    this.attempts += 1;
  }

  record(response: LlmResponse): void {
    this.inputTokens += response.inputTokens ?? 0;
    this.outputTokens += response.outputTokens ?? 0;
    this.model = response.model;
  }
}
