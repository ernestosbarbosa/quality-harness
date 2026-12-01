import { randomUUID } from "node:crypto";
import { Hono, type Context } from "hono";
import type { LlmClient } from "./llm/client.js";
import { estimateCostUsd, pricingFromEnv, type Pricing } from "./llm/cost.js";
import { isAuthError } from "./llm/errors.js";
import { UsageMeter } from "./llm/meter.js";
import { noTraces, type Outcome, type Trace, type TraceSink } from "./observability/trace.js";
import { BudgetError, ClassificationError } from "./triage/classify.js";
import { TriageRequestSchema, type TriageResult } from "./triage/schema.js";
import { triage } from "./triage/triage.js";

export interface AppOptions {
  /** Para onde vai um trace por chamada de POST /triage (fase 5). Sem destino, nenhum. */
  traces?: TraceSink;
  /** Preço do modelo para o custo; sem a opção, vem do ambiente. */
  pricing?: Pricing | null;
}

type Status = 200 | 400 | 413 | 500 | 502;

export function createApp(llm: LlmClient, options: AppOptions = {}) {
  const app = new Hono();
  const traces = options.traces ?? noTraces;
  const pricing = options.pricing === undefined ? pricingFromEnv() : options.pricing;

  // Falha alto e com a causa: um erro escondido num 500 genérico é o que faz
  // alguém "testar na mão" em vez de ler o motivo.
  app.onError((error, c) => {
    console.error(error);
    return c.json({ error: "Falha interna na triagem", detail: error.message }, 500);
  });

  app.get("/health", (c) => c.json({ ok: true, llm: llm.name }));

  app.post("/triage", async (c) => {
    const traceId = randomUUID();
    const startedAt = performance.now();
    const meter = new UsageMeter();

    // Toda saída da rota passa por aqui: grava o trace e responde. O código
    // do desfecho vai na resposta de erro (`code`) e no trace (`outcome`).
    const finish = async (ctx: Context, status: Status, outcome: Outcome, body: object, result?: TriageResult) => {
      const trace: Trace = {
        traceId,
        at: new Date().toISOString(),
        outcome,
        status,
        latencyMs: Math.round(performance.now() - startedAt),
        llm: llm.name,
        model: meter.model,
        attempts: meter.attempts,
        inputTokens: meter.inputTokens,
        outputTokens: meter.outputTokens,
        estimatedCostUsd: estimateCostUsd(meter.inputTokens, meter.outputTokens, pricing),
        flags: result?.flags ?? [],
        severity: result?.severity ?? null,
        component: result?.component ?? null,
        duplicate: Boolean(result?.duplicateOf),
      };
      if (outcome !== "ok" && "detail" in body && typeof body.detail === "string") trace.error = body.detail;
      try {
        await traces.write(trace);
      } catch (error) {
        // Observabilidade não derruba o produto: sem trace, a resposta sai igual.
        console.error(`trace ${traceId} não gravado em ${traces.name}:`, error);
      }
      ctx.header("x-trace-id", traceId);
      return ctx.json(outcome === "ok" ? body : { ...body, code: outcome }, status);
    };

    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return finish(c, 400, "invalid", { error: "O corpo precisa ser JSON" });
    }

    const parsed = TriageRequestSchema.safeParse(body);
    if (!parsed.success) {
      const issues = parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
      return finish(c, 400, "invalid", { error: "Relato inválido", issues });
    }

    try {
      const result = await triage(parsed.data, llm, { id: traceId, meter, pricing });
      return await finish(c, 200, "ok", result, result);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      if (error instanceof ClassificationError) {
        return finish(c, 502, "contract", { error: "A resposta do modelo não passou no contrato", detail });
      }
      if (error instanceof BudgetError) {
        return finish(c, 413, "over_budget", { error: "Relato acima do orçamento do modelo", detail });
      }
      if (isAuthError(error)) {
        return finish(c, 502, "llm_auth", { error: "O provedor do modelo recusou a chave", detail });
      }
      console.error(error);
      return finish(c, 500, "error", { error: "Falha interna na triagem", detail });
    }
  });

  return app;
}
