// A parte com IA: o modelo lê o relato e devolve severidade, componente e um
// motivo. O prompt é dado; a resposta só vale depois de passar no schema.
import type { LlmClient } from "../llm/client.js";
import { COMPONENTS, ClassificationSchema, SEVERITIES, type BugReport, type Classification } from "./schema.js";

export const SYSTEM_PROMPT = `Você faz a triagem de relatos de bug de uma loja virtual.
Para cada relato, responda APENAS com um objeto JSON, sem texto antes ou depois, no formato:
{"severity": "...", "component": "...", "rationale": "..."}

severity, uma de: ${SEVERITIES.join(", ")}.
- blocker: impede compra ou login para todos; sem contorno.
- critical: perda de dados, cobrança errada ou falha para muitos usuários; contorno difícil.
- major: funcionalidade importante falha para parte dos usuários; há contorno.
- minor: comportamento errado com pouco impacto; contorno simples.
- trivial: estético ou de texto.

component, um de: ${COMPONENTS.join(", ")}. Use "other" quando nenhum encaixar.

rationale: uma frase em português, até 300 caracteres, dizendo por que essa severidade.`;

export function buildUserPrompt(report: BugReport): string {
  const steps = report.steps.length ? report.steps.map((s, i) => `${i + 1}. ${s}`).join("\n") : "(não informados)";
  return [
    `Título: ${report.title}`,
    `Descrição: ${report.description}`,
    `Passos para reproduzir:\n${steps}`,
    `Ambiente: ${report.environment ?? "(não informado)"}`,
  ].join("\n\n");
}

export class ClassificationError extends Error {
  constructor(message: string, readonly raw: string) {
    super(message);
    this.name = "ClassificationError";
  }
}

/** Extrai o primeiro objeto JSON do texto e valida contra o schema. */
export function parseClassification(text: string): Classification {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new ClassificationError("A resposta não contém um objeto JSON", text);
  let candidate: unknown;
  try {
    candidate = JSON.parse(text.slice(start, end + 1));
  } catch {
    throw new ClassificationError("A resposta não é JSON válido", text);
  }
  const parsed = ClassificationSchema.safeParse(candidate);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new ClassificationError(`A resposta não segue o contrato (${issues})`, text);
  }
  return parsed.data;
}

export async function classify(
  report: BugReport,
  llm: LlmClient,
): Promise<Classification & { model: string; latencyMs: number }> {
  const startedAt = performance.now();
  const response = await llm.complete({ system: SYSTEM_PROMPT, user: buildUserPrompt(report), maxTokens: 300 });
  const latencyMs = Math.round(performance.now() - startedAt);
  return { ...parseClassification(response.text), model: response.model, latencyMs };
}
