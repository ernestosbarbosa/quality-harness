// O fluxo inteiro: valida (quem chama), procura duplicata (sem IA), marca
// sinais de injeção (sem IA), classifica (com IA, validada) e devolve um
// resultado só, com o uso de tokens e o custo da chamada.
import { randomUUID } from "node:crypto";
import type { LlmClient } from "../llm/client.js";
import { classify, type ClassifyOptions } from "./classify.js";
import { findDuplicate } from "./dedup.js";
import { detectInjection } from "./injection.js";
import { normalizeText } from "./normalize.js";
import type { TriageRequest, TriageResult } from "./schema.js";

export function reportText(report: TriageRequest["report"]): string {
  return [report.title, report.description, ...report.steps, report.environment ?? ""].join("\n");
}

export interface TriageOptions extends ClassifyOptions {
  /** O id do resultado; a app passa o mesmo id do trace. */
  id?: string;
}

export async function triage(request: TriageRequest, llm: LlmClient, options: TriageOptions = {}): Promise<TriageResult> {
  const { report, knownReports } = request;
  const duplicateOf = findDuplicate(report, knownReports);
  const flags = detectInjection(reportText(report)).map((name) => `possible-prompt-injection:${name}`);
  const classification = await classify(report, llm, options);
  return {
    id: options.id ?? randomUUID(),
    normalizedTitle: normalizeText(report.title),
    duplicateOf,
    flags,
    ...classification,
  };
}
