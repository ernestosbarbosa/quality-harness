// A única porta para o modelo. Tudo que fala com IA passa por aqui, e é
// por isso que dá para trocar o modelo real por uma gravação sem mexer no
// resto do código.
export interface LlmRequest {
  system: string;
  user: string;
  maxTokens?: number;
}

export interface LlmResponse {
  text: string;
  model: string;
  inputTokens?: number;
  outputTokens?: number;
}

export interface LlmClient {
  readonly name: string;
  complete(request: LlmRequest): Promise<LlmResponse>;
}
