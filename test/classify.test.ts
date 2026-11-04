import { describe, expect, it } from "vitest";
import { ClassificationError, SYSTEM_PROMPT, buildUserPrompt, classify, parseClassification } from "../src/triage/classify.js";
import { sampleReport, stubLlm, validReply } from "./helpers.js";

describe("parseClassification", () => {
  it("aceita o JSON no contrato", () => {
    expect(parseClassification(validReply)).toEqual({
      severity: "blocker",
      component: "checkout",
      rationale: "Impede a compra para todos os usuários de Safari e não há contorno.",
    });
  });

  it("aceita JSON com texto em volta", () => {
    expect(parseClassification(`Aqui está:\n${validReply}\nEspero ter ajudado.`).severity).toBe("blocker");
  });

  it("rejeita texto sem JSON", () => {
    expect(() => parseClassification("não sei dizer")).toThrow(ClassificationError);
  });

  it("rejeita JSON quebrado", () => {
    expect(() => parseClassification('{"severity": "major",}')).toThrow(/JSON válido/);
  });

  it("rejeita severidade fora da lista", () => {
    const text = JSON.stringify({ severity: "urgente", component: "checkout", rationale: "x" });
    expect(() => parseClassification(text)).toThrow(/severity/);
  });

  it("rejeita componente fora da lista", () => {
    const text = JSON.stringify({ severity: "major", component: "carrinho", rationale: "x" });
    expect(() => parseClassification(text)).toThrow(/component/);
  });

  it("guarda a resposta crua no erro", () => {
    let caught: unknown;
    try {
      parseClassification("texto solto");
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ClassificationError);
    expect((caught as ClassificationError).raw).toBe("texto solto");
  });
});

describe("buildUserPrompt", () => {
  it("leva título, descrição, passos numerados e ambiente", () => {
    const prompt = buildUserPrompt(sampleReport);
    expect(prompt).toContain("Título: Botão de finalizar compra");
    expect(prompt).toContain("1. Adicionar um produto ao carrinho");
    expect(prompt).toContain("3. Clicar em Finalizar compra");
    expect(prompt).toContain("Ambiente: Safari 17.4, macOS");
  });

  it("diz quando não há passos nem ambiente", () => {
    const prompt = buildUserPrompt({ title: "Título qualquer", description: "Descrição qualquer", steps: [] });
    expect(prompt).toContain("(não informados)");
    expect(prompt).toContain("Ambiente: (não informado)");
  });
});

describe("classify", () => {
  it("manda o prompt do sistema e devolve a classificação com modelo e latência", async () => {
    const llm = stubLlm(validReply, "modelo-x");
    const result = await classify(sampleReport, llm);
    expect(llm.calls[0]?.system).toBe(SYSTEM_PROMPT);
    expect(result.severity).toBe("blocker");
    expect(result.model).toBe("modelo-x");
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it("propaga o erro de contrato", async () => {
    await expect(classify(sampleReport, stubLlm("?"))).rejects.toThrow(ClassificationError);
  });
});
