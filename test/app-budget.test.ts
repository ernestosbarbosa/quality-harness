import { describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { BudgetError } from "../src/triage/classify.js";
import { sampleReport, stubLlm, validReply } from "./helpers.js";

// O schema de hoje não deixa um relato chegar ao teto, então o caminho do 413
// é provado substituindo a triagem: o que se testa aqui é o mapeamento do
// erro para a resposta, que precisa existir antes de o teto ser alcançável.
vi.mock("../src/triage/triage.js", () => ({
  triage: () => Promise.reject(new BudgetError(25_000, 20_000)),
}));

describe("POST /triage acima do orçamento", () => {
  it("devolve 413 com o tamanho e o teto", async () => {
    const res = await createApp(stubLlm(validReply)).request("/triage", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ report: sampleReport }),
    });
    expect(res.status).toBe(413);
    const body = (await res.json()) as { error: string; detail: string };
    expect(body.error).toBe("Relato acima do orçamento do modelo");
    expect(body.detail).toContain("25000");
  });
});
