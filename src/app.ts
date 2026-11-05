import { Hono } from "hono";
import type { LlmClient } from "./llm/client.js";
import { BudgetError, ClassificationError } from "./triage/classify.js";
import { TriageRequestSchema } from "./triage/schema.js";
import { triage } from "./triage/triage.js";

export function createApp(llm: LlmClient) {
  const app = new Hono();

  // Falha alto e com a causa: um erro escondido num 500 genérico é o que faz
  // alguém "testar na mão" em vez de ler o motivo.
  app.onError((error, c) => {
    console.error(error);
    return c.json({ error: "Falha interna na triagem", detail: error.message }, 500);
  });

  app.get("/health", (c) => c.json({ ok: true, llm: llm.name }));

  app.post("/triage", async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "O corpo precisa ser JSON" }, 400);
    }

    const parsed = TriageRequestSchema.safeParse(body);
    if (!parsed.success) {
      const issues = parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
      return c.json({ error: "Relato inválido", issues }, 400);
    }

    try {
      return c.json(await triage(parsed.data, llm));
    } catch (error) {
      if (error instanceof ClassificationError) {
        return c.json({ error: "A resposta do modelo não passou no contrato", detail: error.message }, 502);
      }
      if (error instanceof BudgetError) {
        return c.json({ error: "Relato acima do orçamento do modelo", detail: error.message }, 413);
      }
      throw error;
    }
  });

  return app;
}
