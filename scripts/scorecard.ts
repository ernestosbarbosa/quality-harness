// O scorecard (fase 5): uma página que a liderança lê sem abrir o log. Junta o
// que já existe espalhado: o resultado de cada gate, a cobertura, as métricas
// dos evals, o eval do juiz e a operação (chamadas, novas tentativas, tokens,
// custo, latência). No PR vira um comentário que se atualiza; toda segunda, o
// eval ao vivo publica o da semana numa issue, com o que os gates barraram.
//
//   npx tsx scripts/scorecard.ts --context "PR #12" --needs needs.json \
//     --coverage coverage/coverage-summary.json --report evals/report.json \
//     --judge evals/judge-report.json --blocked ci-jobs.json --out scorecard.md
//
// Toda entrada é opcional: o que faltar sai como "sem dados", nunca como zero.
import { existsSync, readFileSync, writeFileSync } from "node:fs";

export const MARKER = "<!-- scorecard -->";

interface Metric {
  name: string;
  value: number;
  threshold: number;
  passed: boolean;
}

export interface Operation {
  priced: boolean;
  triage: {
    calls: number;
    outcomes: Record<string, number>;
    retried: number;
    retry_rate: number;
    input_tokens: number;
    output_tokens: number;
    cost_usd: number | null;
    cost_per_call_usd: number | null;
    latency_ms: { p50: number | null; p95: number | null };
    flagged: number;
  };
  judge: { calls: number; input_tokens: number; output_tokens: number; cost_usd: number | null } | null;
}

export interface EvalReport {
  mode: string;
  model: string;
  cases: number;
  metrics: Metric[];
  operation?: Operation | null;
}

export interface JudgeReport {
  mode: string;
  model: string;
  items: number;
  metrics: Metric[];
}

export interface ScorecardInput {
  context: string;
  /** O `needs` do job no Actions: o resultado de cada gate desta execução. */
  needs?: Record<string, { result: string }>;
  coverage?: { total: { lines: { pct: number }; branches: { pct: number } } };
  report?: EvalReport;
  judge?: JudgeReport;
  /** Os jobs do CI nos PRs dos últimos sete dias, para a visão da semana. */
  blocked?: { name: string; conclusion: string | null }[];
}

const RESULT: Record<string, string> = { success: "passou", failure: "**barrou**", cancelled: "cancelado", skipped: "não rodou" };
// O `needs` do Actions usa o id do job; a tabela usa o nome que aparece no PR.
const GATE_NAMES: Record<string, string> = { dependencies: "dependências" };
const gateName = (id: string) => GATE_NAMES[id] ?? id;
const pct = (value: number) => `${Math.round(value * 100)}%`;
const usd = (value: number | null, digits = 4) => (value === null ? "sem preço" : `US$ ${value.toFixed(digits)}`);
const int = (value: number) => value.toLocaleString("pt-BR");
const metricValue = (m: Metric) => (m.name === "judge_mean" ? m.value.toFixed(2) : pct(m.value));
const metricLimit = (m: Metric) => (m.name === "judge_mean" ? m.threshold.toFixed(2) : pct(m.threshold));

function metricTable(metrics: Metric[]): string[] {
  return [
    "| Métrica | Valor | Limite | |",
    "| --- | --- | --- | --- |",
    ...metrics.map((m) => `| ${m.name} | ${metricValue(m)} | ${metricLimit(m)} | ${m.passed ? "ok" : "**abaixo**"} |`),
  ];
}

/** A primeira linha que a liderança lê: pode ir ou não, e por quê. */
export function verdict(input: ScorecardInput): string {
  const evalsBelow = [...(input.report?.metrics ?? []), ...(input.judge?.metrics ?? [])].filter((m) => !m.passed).map((m) => m.name);
  if (input.needs) {
    const failed = Object.entries(input.needs)
      .filter(([, need]) => need.result !== "success")
      .map(([id]) => gateName(id));
    if (failed.length === 0) return "**Pode ir para a main:** todos os gates passaram.";
    return `**Barrado** por ${failed.join(", ")}${evalsBelow.length ? ` (abaixo do limite: ${evalsBelow.join(", ")})` : ""}.`;
  }
  if (!input.report && !input.judge) return "Sem dados de eval nesta rodada.";
  return evalsBelow.length ? `**Abaixo do limite:** ${evalsBelow.join(", ")}.` : "**Dentro dos limites:** todas as métricas dos evals.";
}

function gatesSection(input: ScorecardInput): string[] {
  if (!input.needs) return [];
  const lines = ["", "### Gates", "", "| Gate | Resultado |", "| --- | --- |"];
  lines.push(...Object.entries(input.needs).map(([id, need]) => `| ${gateName(id)} | ${RESULT[need.result] ?? need.result} |`));
  if (input.coverage) {
    const { lines: covLines, branches } = input.coverage.total;
    lines.push("", `Cobertura total: linhas ${covLines.pct}%, branches ${branches.pct}% (o gate vale por arquivo: 90% e 85%).`);
  }
  return lines;
}

function qualitySection(report: EvalReport | undefined): string[] {
  if (!report) return ["", "### Qualidade da IA", "", "Sem relatório dos evals nesta rodada."];
  return ["", `### Qualidade da IA · ${report.model} (${report.cases} casos, modo ${report.mode})`, "", ...metricTable(report.metrics)];
}

function judgeSection(judge: JudgeReport | undefined): string[] {
  if (!judge) return [];
  return [
    "",
    `### O juiz, avaliado (${judge.items} motivos rotulados)`,
    "",
    ...metricTable(judge.metrics),
    "",
    "judge_good_kept: motivos bons que o juiz aprovou. judge_bad_caught: motivos ruins que ele reprovou.",
  ];
}

function operationSection(report: EvalReport | undefined): string[] {
  const operation = report?.operation;
  if (!operation) return [];
  const { triage, judge } = operation;
  const outcomes =
    Object.entries(triage.outcomes)
      .map(([name, count]) => `${name} ${count}`)
      .join(", ") || "-";
  const latency = (value: number | null) => (value === null ? "-" : `${value} ms`);
  const perCall = triage.cost_per_call_usd === null ? "" : ` (${usd(triage.cost_per_call_usd, 5)} por chamada)`;
  const lines = [
    "",
    "### Operação",
    "",
    "| | Triagem | Juiz |",
    "| --- | --- | --- |",
    `| Chamadas | ${triage.calls} | ${judge?.calls ?? "-"} |`,
    `| Desfechos | ${outcomes} | - |`,
    `| Novas tentativas | ${triage.retried} (${pct(triage.retry_rate)}) | - |`,
    `| Tokens, entrada / saída | ${int(triage.input_tokens)} / ${int(triage.output_tokens)} | ${judge ? `${int(judge.input_tokens)} / ${int(judge.output_tokens)}` : "-"} |`,
    `| Custo | ${usd(triage.cost_usd)}${perCall} | ${judge ? usd(judge.cost_usd) : "-"} |`,
    `| Latência p50 / p95 | ${latency(triage.latency_ms.p50)} / ${latency(triage.latency_ms.p95)} | - |`,
    `| Marcadas como possível injeção | ${triage.flagged} | - |`,
  ];
  if (!operation.priced) lines.push("", "Sem preço configurado: o custo fica de fora, nunca é inventado.");
  if (report.mode === "recorded") lines.push("", "Modo gravado: a latência é a da app respondendo das gravações; a do modelo aparece no eval ao vivo.");
  return lines;
}

function blockedSection(blocked: ScorecardInput["blocked"]): string[] {
  if (!blocked) return [];
  const lines = ["", "### O que os gates barraram nos últimos 7 dias"];
  if (blocked.length === 0) return [...lines, "", "Nenhum PR rodou o CI na semana."];
  const byGate = new Map<string, { runs: number; failed: number }>();
  for (const job of blocked) {
    const entry = byGate.get(job.name) ?? { runs: 0, failed: 0 };
    entry.runs += 1;
    if (job.conclusion === "failure") entry.failed += 1;
    byGate.set(job.name, entry);
  }
  lines.push("", "| Gate | Execuções em PR | Barrou |", "| --- | --- | --- |");
  for (const [name, { runs, failed }] of [...byGate].sort(([a], [b]) => a.localeCompare(b))) lines.push(`| ${name} | ${runs} | ${failed} |`);
  return lines;
}

export function buildScorecard(input: ScorecardInput): string {
  return (
    [
      MARKER,
      `## Scorecard da triagem · ${input.context}`,
      "",
      verdict(input),
      ...gatesSection(input),
      ...qualitySection(input.report),
      ...judgeSection(input.judge),
      ...operationSection(input.report),
      ...blockedSection(input.blocked),
    ].join("\n") + "\n"
  );
}

/** Lê `--nome valor`; um arquivo que não existe vira ausência, para o scorecard dizer "sem dados". */
export function inputFromArgs(argv: string[], read: (file: string) => string | null = readIfExists): ScorecardInput & { out?: string } {
  const args = new Map<string, string>();
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (!flag?.startsWith("--") || value === undefined) throw new Error(`Argumento inválido perto de "${flag ?? ""}". Use --nome valor.`);
    args.set(flag.slice(2), value);
  }
  const json = <T>(name: string): T | undefined => {
    const file = args.get(name);
    const text = file ? read(file) : null;
    return text ? (JSON.parse(text) as T) : undefined;
  };
  const input: ScorecardInput & { out?: string } = { context: args.get("context") ?? "execução local" };
  const needs = json<ScorecardInput["needs"]>("needs");
  const coverage = json<ScorecardInput["coverage"]>("coverage");
  const report = json<EvalReport>("report");
  const judge = json<JudgeReport>("judge");
  const blocked = json<ScorecardInput["blocked"]>("blocked");
  if (needs) input.needs = needs;
  if (coverage) input.coverage = coverage;
  if (report) input.report = report;
  if (judge) input.judge = judge;
  if (blocked) input.blocked = blocked;
  const out = args.get("out");
  if (out) input.out = out;
  return input;
}

function readIfExists(file: string): string | null {
  return existsSync(file) ? readFileSync(file, "utf8") : null;
}

if (process.argv[1]?.endsWith("scorecard.ts")) {
  const { out, ...input } = inputFromArgs(process.argv.slice(2));
  const text = buildScorecard(input);
  if (out) writeFileSync(out, text, "utf8");
  else process.stdout.write(text);
}
