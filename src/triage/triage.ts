// O fluxo inteiro: valida (quem chama), procura duplicata (sem IA), classifica
// (com IA, validada) e devolve um resultado só.
import { randomUUID } from "node:crypto";
import type { LlmClient } from "../llm/client.js";
import { classify } from "./classify.js";
import { findDuplicate } from "./dedup.js";
import { normalizeText } from "./normalize.js";
import type { TriageRequest, TriageResult } from "./schema.js";

export async function triage(request: TriageRequest, llm: LlmClient): Promise<TriageResult> {
  const { report, knownReports } = request;
  const duplicateOf = findDuplicate(report, knownReports);
  const classification = await classify(report, llm);
  return {
    id: randomUUID(),
    normalizedTitle: normalizeText(report.title),
    duplicateOf,
    ...classification,
  };
}
