// O contrato da triagem. É a "spec como contrato": o que entra e o que sai
// está escrito aqui antes de qualquer código, e tudo o que o modelo devolve
// passa por este mesmo schema antes de chegar a alguém.
import { z } from "zod";
import type { Usage } from "../llm/cost.js";

export const SEVERITIES = ["blocker", "critical", "major", "minor", "trivial"] as const;
export type Severity = (typeof SEVERITIES)[number];

export const COMPONENTS = ["checkout", "catalog", "search", "auth", "payments", "notifications", "other"] as const;
export type Component = (typeof COMPONENTS)[number];

export const KnownReportSchema = z.object({
  id: z.string().trim().min(1).max(64),
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(5000).default(""),
});
export type KnownReport = z.infer<typeof KnownReportSchema>;

export const BugReportSchema = z.object({
  title: z.string().trim().min(5).max(200),
  description: z.string().trim().min(10).max(5000),
  steps: z.array(z.string().trim().min(1).max(500)).max(30).default([]),
  environment: z.string().trim().max(200).optional(),
});
export type BugReport = z.infer<typeof BugReportSchema>;

export const TriageRequestSchema = z.object({
  report: BugReportSchema,
  knownReports: z.array(KnownReportSchema).max(500).default([]),
});
export type TriageRequest = z.infer<typeof TriageRequestSchema>;

// O que o modelo tem de devolver. Qualquer coisa fora disto é erro, não "quase".
export const ClassificationSchema = z.object({
  severity: z.enum(SEVERITIES),
  component: z.enum(COMPONENTS),
  rationale: z.string().trim().min(1).max(500),
});
export type Classification = z.infer<typeof ClassificationSchema>;

export interface DuplicateMatch {
  id: string;
  similarity: number;
}

export interface TriageResult extends Classification {
  id: string;
  normalizedTitle: string;
  duplicateOf: DuplicateMatch | null;
  /** Sinais determinísticos sobre o relato, como `possible-prompt-injection:<padrão>`. Informam; não decidem. */
  flags: string[];
  model: string;
  latencyMs: number;
  usage: Usage;
}
