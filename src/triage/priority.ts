// Prioridade na fila de triagem: severidade, criticidade do componente,
// duplicata e idade do relato viram uma nota de 0 a 100 e um rótulo de P0 a P3.
import type { Component, Severity } from "./schema.js";

const SEVERITY_WEIGHT: Record<Severity, number> = {
  blocker: 50,
  critical: 40,
  major: 25,
  minor: 10,
  trivial: 5,
};

const CRITICAL_COMPONENTS: ReadonlySet<Component> = new Set<Component>(["checkout", "payments", "auth"]);

export interface PriorityInput {
  severity: Severity;
  component: Component;
  duplicateOf: string | null;
  ageDays: number;
}

export type PriorityLabel = "P0" | "P1" | "P2" | "P3";

export function priorityOf(input: PriorityInput): number {
  if (input.duplicateOf) return 0;
  let score = SEVERITY_WEIGHT[input.severity];
  score += CRITICAL_COMPONENTS.has(input.component) ? 25 : 0;
  score += input.ageDays > 30 ? 20 : input.ageDays > 7 ? 10 : 0;
  return Math.min(score, 100);
}

export function priorityLabel(score: number): PriorityLabel {
  if (score >= 80) return "P0";
  if (score >= 60) return "P1";
  if (score >= 30) return "P2";
  return "P3";
}
