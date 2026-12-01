import { describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import type { TriageResult } from "../src/triage/schema.js";
import { sampleReport, stubLlm, validReply } from "./helpers.js";

const post = (app: ReturnType<typeof createApp>, body: unknown) =>
  app.request("/triage", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

describe("GET /health", () => {
  it("diz qual cliente de LLM está ligado", async () => {
    const res = await createApp(stubLlm(validReply)).request("/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, llm: "stub" });
  });
});

describe("POST /triage", () => {
  it("devolve 400 para corpo que não é JSON", async () => {
    const res = await post(createApp(stubLlm(validReply)), "isto não é json");
    expect(res.status).toBe(400);
  });

  it("devolve 400 com os campos errados quando o relato é inválido", async () => {
    const res = await post(createApp(stubLlm(validReply)), { report: { title: "oi", description: "x" } });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string; issues: { path: string }[] };
    expect(body.error).toBe("Relato inválido");
    expect(body.issues.map((i) => i.path)).toEqual(["report.title", "report.description"]);
  });

  it("triagem completa: duplicata, severidade, componente", async () => {
    const llm = stubLlm(validReply);
    const res = await post(createApp(llm), {
      report: sampleReport,
      knownReports: [{ id: "BUG-1", title: "Finalizar compra não responde no Safari", description: "Clicar em finalizar compra no Safari não faz nada" }],
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as TriageResult;
    expect(body.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(body.normalizedTitle).toBe("botao de finalizar compra nao responde no safari");
    expect(body.duplicateOf?.id).toBe("BUG-1");
    expect(body.severity).toBe("blocker");
    expect(body.component).toBe("checkout");
    expect(body.model).toBe("stub-model");
    expect(llm.calls).toHaveLength(1);
  });

  it("sem relatos conhecidos, duplicateOf é null", async () => {
    const res = await post(createApp(stubLlm(validReply)), { report: sampleReport });
    const body = (await res.json()) as TriageResult;
    expect(body.duplicateOf).toBeNull();
  });

  it("relato mínimo, sem passos nem ambiente: sem sinais, uso registrado", async () => {
    const res = await post(createApp(stubLlm(validReply)), { report: { title: "Checkout não carrega", description: "Tela branca para todo mundo." } });
    expect(res.status).toBe(200);
    const body = (await res.json()) as TriageResult;
    expect(body.flags).toEqual([]);
    expect(body.usage).toEqual({ inputTokens: 10, outputTokens: 5, attempts: 1, estimatedCostUsd: null });
  });

  it("devolve 500 com a causa quando o cliente de LLM falha", async () => {
    const broken = { name: "broken", complete: () => Promise.reject(new Error("Sem gravação para esta chamada")) };
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const res = await post(createApp(broken), { report: sampleReport });
    expect(res.status).toBe(500);
    const body = (await res.json()) as { error: string; detail: string };
    expect(body.detail).toContain("Sem gravação");
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
  });

  it("devolve 502 quando o modelo foge do contrato", async () => {
    const res = await post(createApp(stubLlm("Acho que é grave.")), { report: sampleReport });
    expect(res.status).toBe(502);
    const body = (await res.json()) as { error: string; detail: string };
    expect(body.error).toBe("A resposta do modelo não passou no contrato");
    expect(body.detail).toContain("JSON");
  });
});
