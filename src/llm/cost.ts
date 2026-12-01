// Custo por chamada. O preço vem do ambiente, porque muda por modelo e por
// contrato; sem preço configurado o custo é null, nunca um número inventado.
export interface Usage {
  inputTokens: number;
  outputTokens: number;
  attempts: number;
  estimatedCostUsd: number | null;
}

export interface Pricing {
  inputUsdPerMillion: number;
  outputUsdPerMillion: number;
}

export function pricingFromEnv(env: NodeJS.ProcessEnv = process.env): Pricing | null {
  const input = Number(env.LLM_PRICE_INPUT_USD_PER_MTOK);
  const output = Number(env.LLM_PRICE_OUTPUT_USD_PER_MTOK);
  if (!env.LLM_PRICE_INPUT_USD_PER_MTOK || !env.LLM_PRICE_OUTPUT_USD_PER_MTOK) return null;
  if (!Number.isFinite(input) || !Number.isFinite(output) || input < 0 || output < 0) return null;
  return { inputUsdPerMillion: input, outputUsdPerMillion: output };
}

export function estimateCostUsd(inputTokens: number, outputTokens: number, pricing: Pricing | null): number | null {
  if (!pricing) return null;
  const cost = (inputTokens * pricing.inputUsdPerMillion + outputTokens * pricing.outputUsdPerMillion) / 1_000_000;
  return Math.round(cost * 1_000_000) / 1_000_000;
}
