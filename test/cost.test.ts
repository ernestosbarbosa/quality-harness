import { describe, expect, it } from "vitest";
import { estimateCostUsd, pricingFromEnv } from "../src/llm/cost.js";

describe("pricingFromEnv", () => {
  it("é null sem as duas variáveis", () => {
    expect(pricingFromEnv({})).toBeNull();
    expect(pricingFromEnv({ LLM_PRICE_INPUT_USD_PER_MTOK: "1" })).toBeNull();
  });

  it("lê os dois preços", () => {
    expect(pricingFromEnv({ LLM_PRICE_INPUT_USD_PER_MTOK: "0.8", LLM_PRICE_OUTPUT_USD_PER_MTOK: "4" })).toEqual({
      inputUsdPerMillion: 0.8,
      outputUsdPerMillion: 4,
    });
  });

  it("rejeita preço inválido ou negativo", () => {
    expect(pricingFromEnv({ LLM_PRICE_INPUT_USD_PER_MTOK: "x", LLM_PRICE_OUTPUT_USD_PER_MTOK: "4" })).toBeNull();
    expect(pricingFromEnv({ LLM_PRICE_INPUT_USD_PER_MTOK: "-1", LLM_PRICE_OUTPUT_USD_PER_MTOK: "4" })).toBeNull();
  });
});

describe("estimateCostUsd", () => {
  it("é null sem preço: nunca um número inventado", () => {
    expect(estimateCostUsd(1000, 100, null)).toBeNull();
  });

  it("calcula por milhão de tokens, com seis casas", () => {
    expect(estimateCostUsd(1_000_000, 0, { inputUsdPerMillion: 1, outputUsdPerMillion: 5 })).toBe(1);
    expect(estimateCostUsd(500, 100, { inputUsdPerMillion: 1, outputUsdPerMillion: 5 })).toBe(0.001);
    expect(estimateCostUsd(0, 0, { inputUsdPerMillion: 1, outputUsdPerMillion: 5 })).toBe(0);
  });
});
