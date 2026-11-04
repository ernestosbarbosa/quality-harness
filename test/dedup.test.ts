import { describe, expect, it } from "vitest";
import { DUPLICATE_THRESHOLD, findDuplicate, jaccard, similarity } from "../src/triage/dedup.js";

describe("jaccard", () => {
  it("é 1 para conjuntos iguais e 0 para disjuntos", () => {
    expect(jaccard(new Set(["a", "b"]), new Set(["a", "b"]))).toBe(1);
    expect(jaccard(new Set(["a"]), new Set(["b"]))).toBe(0);
  });

  it("é 0 para dois conjuntos vazios", () => {
    expect(jaccard(new Set(), new Set())).toBe(0);
  });

  it("mede a interseção sobre a união", () => {
    expect(jaccard(new Set(["a", "b", "c"]), new Set(["b", "c", "d"]))).toBeCloseTo(0.5);
  });
});

describe("similarity", () => {
  it("vale pelo título quando as descrições são diferentes", () => {
    const score = similarity(
      { title: "Finalizar compra não responde no Safari", description: "Relato longo e detalhado com muitas palavras diferentes sobre o ambiente do cliente" },
      { title: "Finalizar compra não responde no Safari", description: "Outro texto, outras palavras, outro cliente" },
    );
    expect(score).toBe(1);
  });

  it("vale pelo texto inteiro quando os títulos são diferentes", () => {
    const score = similarity(
      { title: "Erro no pagamento", description: "O cartão de crédito é recusado com saldo disponível no checkout" },
      { title: "Cartão recusado", description: "O cartão de crédito é recusado com saldo disponível no checkout" },
    );
    expect(score).toBeGreaterThan(0.6);
  });
});

describe("findDuplicate", () => {
  const known = [
    { id: "BUG-1", title: "Finalizar compra não responde no Safari", description: "Clicar em finalizar compra no Safari não faz nada" },
    { id: "BUG-2", title: "Busca devolve produtos esgotados", description: "A busca lista itens sem estoque" },
  ];

  it("acha o relato parecido acima do limite", () => {
    const match = findDuplicate(
      { title: "Botão finalizar compra não responde (Safari 17)", description: "No Safari, finalizar compra não faz nada" },
      known,
    );
    expect(match?.id).toBe("BUG-1");
    expect(match?.similarity).toBeGreaterThanOrEqual(DUPLICATE_THRESHOLD);
  });

  it("devolve null quando nada parece", () => {
    expect(findDuplicate({ title: "E-mail de boas-vindas com logo errado", description: "O logo antigo aparece no e-mail" }, known)).toBeNull();
  });

  it("devolve null sem relatos conhecidos", () => {
    expect(findDuplicate({ title: "Qualquer coisa aqui", description: "Qualquer descrição aqui" }, [])).toBeNull();
  });

  it("respeita o limite informado", () => {
    const report = { title: "Busca devolve produtos esgotados às vezes", description: "A busca lista itens sem estoque em alguns casos" };
    expect(findDuplicate(report, known, 0.99)).toBeNull();
    expect(findDuplicate(report, known, 0.3)?.id).toBe("BUG-2");
  });
});
