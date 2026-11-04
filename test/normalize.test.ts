import { describe, expect, it } from "vitest";
import { normalizeText, tokens } from "../src/triage/normalize.js";

describe("normalizeText", () => {
  it("tira acento, caixa e pontuação", () => {
    expect(normalizeText("Botão NÃO responde!")).toBe("botao nao responde");
  });

  it("tira URL, id e número", () => {
    expect(normalizeText("Pedido 123456 em https://loja.com/p/9 falhou, trace a1b2c3d4e5f6")).toBe("pedido em falhou trace");
  });

  it("junta espaços repetidos", () => {
    expect(normalizeText("  erro   no\n\tcheckout ")).toBe("erro no checkout");
  });
});

describe("tokens", () => {
  it("ignora stopwords e palavras curtas", () => {
    expect([...tokens("O botão de finalizar compra não responde no Safari")]).toEqual([
      "botao",
      "finalizar",
      "compra",
      "responde",
      "safari",
    ]);
  });

  it("não repete palavra", () => {
    expect(tokens("erro erro erro").size).toBe(1);
  });
});
