// Fase 5: um trace por chamada, em todo desfecho. O trace é o que o eval e o
// scorecard somam; se um desfecho não gera trace, o custo dele some da conta.
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { isAuthError } from "../src/llm/errors.js";
import { fileTraces, memoryTraces, noTraces, tracesFromEnv, type Trace } from "../src/observability/trace.js";
import type { TriageResult } from "../src/triage/schema.js";
import { sampleReport, stubLlm, validReply } from "./helpers.js";

const post = (app: ReturnType<typeof createApp>, body: unknown) =>
  app.request("/triage", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

const PRICING = { inputUsdPerMillion: 1, outputUsdPerMillion: 4 };

describe("trace por chamada", () => {
  it("chamada certa: o trace tem o id do resultado, o uso, o custo e o que saiu", async () => {
    const traces = memoryTraces();
    const res = await post(createApp(stubLlm(validReply), { traces, pricing: PRICING }), {
      report: sampleReport,
      knownReports: [{ id: "BUG-1", title: "Finalizar compra não responde no Safari" }],
    });
    const body = (await res.json()) as TriageResult;
    expect(res.headers.get("x-trace-id")).toBe(body.id);
    expect(traces.traces).toHaveLength(1);
    expect(traces.traces[0]).toMatchObject({
      traceId: body.id,
      outcome: "ok",
      status: 200,
      llm: "stub",
      model: "stub-model",
      attempts: 1,
      inputTokens: 10,
      outputTokens: 5,
      estimatedCostUsd: 0.00003,
      flags: [],
      severity: "blocker",
      component: "checkout",
      duplicate: true,
    });
    expect(traces.traces[0]?.at).toMatch(/^\d{4}-\d\d-\d\dT/);
    expect(traces.traces[0]?.error).toBeUndefined();
  });

  it("nunca guarda o texto do relato", async () => {
    const traces = memoryTraces();
    await post(createApp(stubLlm(validReply), { traces }), { report: sampleReport });
    const serialized = JSON.stringify(traces.traces);
    expect(serialized).not.toContain("Safari 17");
    expect(serialized).not.toContain(sampleReport.description);
  });

  it("corpo que não é JSON e relato inválido viram invalid, sem chamar o modelo", async () => {
    const traces = memoryTraces();
    const llm = stubLlm(validReply);
    const app = createApp(llm, { traces, pricing: PRICING });
    const notJson = await post(app, "isto não é json");
    const invalid = await post(app, { report: { title: "oi", description: "x" } });
    expect([notJson.status, invalid.status]).toEqual([400, 400]);
    expect(((await invalid.json()) as { code: string }).code).toBe("invalid");
    expect(traces.traces.map((t) => [t.outcome, t.attempts, t.estimatedCostUsd])).toEqual([
      ["invalid", 0, 0],
      ["invalid", 0, 0],
    ]);
    expect(llm.calls).toHaveLength(0);
  });

  it("fora do contrato: o trace conta as duas tentativas e o custo delas", async () => {
    const traces = memoryTraces();
    const res = await post(createApp(stubLlm("Acho que é grave."), { traces, pricing: PRICING }), { report: sampleReport });
    expect(res.status).toBe(502);
    expect(((await res.json()) as { code: string }).code).toBe("contract");
    expect(traces.traces[0]).toMatchObject({ outcome: "contract", status: 502, attempts: 2, inputTokens: 20, outputTokens: 10, estimatedCostUsd: 0.00006 });
    expect(traces.traces[0]?.error).toContain("JSON");
  });

  it("chave recusada pelo provedor vira 502 llm_auth, com uma tentativa", async () => {
    const traces = memoryTraces();
    const rejected = { name: "openai", complete: () => Promise.reject(Object.assign(new Error("401 invalid api key"), { status: 401 })) };
    const res = await post(createApp(rejected, { traces }), { report: sampleReport });
    expect(res.status).toBe(502);
    const body = (await res.json()) as { error: string; code: string; detail: string };
    expect(body).toMatchObject({ error: "O provedor do modelo recusou a chave", code: "llm_auth" });
    expect(body.detail).toContain("401");
    expect(traces.traces[0]).toMatchObject({ outcome: "llm_auth", attempts: 1, model: null, error: "401 invalid api key" });
  });

  it("outra falha do cliente vira 500 error, com a causa no trace", async () => {
    const traces = memoryTraces();
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const broken = { name: "broken", complete: () => Promise.reject(new Error("rede caiu")) };
    const res = await post(createApp(broken, { traces }), { report: sampleReport });
    expect(res.status).toBe(500);
    expect(((await res.json()) as { code: string }).code).toBe("error");
    expect(traces.traces[0]).toMatchObject({ outcome: "error", error: "rede caiu" });
    log.mockRestore();
  });

  it("um destino de trace quebrado não derruba a resposta", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const broken = { name: "quebrado", write: () => Promise.reject(new Error("disco cheio")) };
    const res = await post(createApp(stubLlm(validReply), { traces: broken }), { report: sampleReport });
    expect(res.status).toBe(200);
    expect(log).toHaveBeenCalledOnce();
    expect(String(log.mock.calls[0]?.[0])).toContain("quebrado");
    log.mockRestore();
  });
});

describe("destinos de trace", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "traces-"));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  const trace = (traceId: string): Trace => ({
    traceId,
    at: "2026-11-04T12:00:00.000Z",
    outcome: "ok",
    status: 200,
    latencyMs: 3,
    llm: "stub",
    model: "m",
    attempts: 1,
    inputTokens: 1,
    outputTokens: 1,
    estimatedCostUsd: null,
    flags: [],
    severity: "minor",
    component: "other",
    duplicate: false,
  });

  it("arquivo: uma linha JSON por trace, criando a pasta", async () => {
    const file = path.join(dir, "sub", "traces.jsonl");
    const sink = fileTraces(file);
    await sink.write(trace("a"));
    await sink.write(trace("b"));
    const lines = (await readFile(file, "utf8")).trim().split("\n");
    expect(lines.map((line) => (JSON.parse(line) as Trace).traceId)).toEqual(["a", "b"]);
    expect(sink.name).toBe(`file(${file})`);
  });

  it('"-" escreve na saída padrão', async () => {
    const out = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    await fileTraces("-").write(trace("c"));
    expect(String(out.mock.calls[0]?.[0])).toBe(JSON.stringify(trace("c")) + "\n");
    out.mockRestore();
  });

  it("TRACE_FILE escolhe o destino; sem ele, nenhum", async () => {
    expect(tracesFromEnv({ TRACE_FILE: path.join(dir, "t.jsonl") }).name).toContain("t.jsonl");
    expect(tracesFromEnv({}).name).toBe("none");
    await expect(noTraces.write(trace("d"))).resolves.toBeUndefined();
  });
});

describe("isAuthError", () => {
  it("401 e 403 em status são chave recusada; o resto não", () => {
    expect([401, 403, 429, 500].map((status) => isAuthError({ status }))).toEqual([true, true, false, false]);
    expect([null, "401", new Error("401"), { code: 401 }].map(isAuthError)).toEqual([false, false, false, false]);
  });
});
