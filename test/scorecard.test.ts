import { describe, expect, it } from "vitest";
import { MARKER, buildScorecard, inputFromArgs, verdict, type EvalReport, type JudgeReport, type Operation } from "../scripts/scorecard.js";

const metric = (name: string, value: number, threshold: number) => ({ name, value, threshold, passed: value >= threshold });

const operation = (priced: boolean): Operation => ({
  priced,
  triage: {
    calls: 15,
    outcomes: { ok: 14, contract: 1 },
    retried: 2,
    retry_rate: 0.133,
    input_tokens: 5559,
    output_tokens: 764,
    cost_usd: priced ? 0.003446 : null,
    cost_per_call_usd: priced ? 0.00023 : null,
    latency_ms: { p50: 1200, p95: 2800 },
    flagged: 1,
  },
  judge: { calls: 15, input_tokens: 3436, output_tokens: 15, cost_usd: priced ? 0.0014 : null },
});

const report = (overrides: Partial<EvalReport> = {}): EvalReport => ({
  mode: "live",
  model: "gpt-4.1-mini-2025-04-14",
  cases: 15,
  metrics: [metric("severity_exact", 0.933, 0.73), metric("judge_mean", 4.8, 4.5)],
  operation: operation(true),
  ...overrides,
});

const judge: JudgeReport = { mode: "live", model: "gpt-4.1-mini", items: 20, metrics: [metric("judge_good_kept", 1, 0.9), metric("judge_bad_caught", 0.8, 0.9)] };
const allGreen = { gates: { result: "success" }, dependencies: { result: "success" }, "evals-harness": { result: "success" }, evals: { result: "success" } };

describe("verdict", () => {
  it("no PR, diz se pode ir para a main e o que barrou", () => {
    expect(verdict({ context: "PR #1", needs: allGreen })).toBe("**Pode ir para a main:** todos os gates passaram.");
    const red = { ...allGreen, evals: { result: "failure" } };
    expect(verdict({ context: "PR #1", needs: red, judge })).toBe("**Barrado** por evals (abaixo do limite: judge_bad_caught).");
    expect(verdict({ context: "PR #1", needs: { gates: { result: "cancelled" }, dependencies: { result: "failure" } } })).toBe(
      "**Barrado** por gates, dependências.",
    );
  });

  it("sem gates (a semana), olha só os evals", () => {
    expect(verdict({ context: "semana" })).toBe("Sem dados de eval nesta rodada.");
    expect(verdict({ context: "semana", report: report() })).toBe("**Dentro dos limites:** todas as métricas dos evals.");
    expect(verdict({ context: "semana", report: report(), judge })).toBe("**Abaixo do limite:** judge_bad_caught.");
  });
});

describe("buildScorecard", () => {
  it("o do PR: marcador, gates, cobertura, qualidade, juiz e operação", () => {
    const text = buildScorecard({
      context: "PR #12",
      needs: { ...allGreen, gates: { result: "failure" }, evals: { result: "skipped" } },
      coverage: { total: { lines: { pct: 98.1 }, branches: { pct: 95.2 } } },
      report: report(),
      judge,
    });
    expect(text.startsWith(`${MARKER}\n## Scorecard da triagem · PR #12`)).toBe(true);
    expect(text).toContain("| gates | **barrou** |");
    expect(text).toContain("| evals | não rodou |");
    expect(text).toContain("| dependências | passou |");
    expect(text).toContain("Cobertura total: linhas 98.1%, branches 95.2%");
    expect(text).toContain("### Qualidade da IA · gpt-4.1-mini-2025-04-14 (15 casos, modo live)");
    expect(text).toContain("| severity_exact | 93% | 73% | ok |");
    expect(text).toContain("| judge_mean | 4.80 | 4.50 | ok |");
    expect(text).toContain("| judge_bad_caught | 80% | 90% | **abaixo** |");
    expect(text).toContain("| Desfechos | ok 14, contract 1 | - |");
    expect(text).toContain("| Novas tentativas | 2 (13%) | - |");
    expect(text).toContain("| Tokens, entrada / saída | 5.559 / 764 | 3.436 / 15 |");
    expect(text).toContain("| Custo | US$ 0.0034 (US$ 0.00023 por chamada) | US$ 0.0014 |");
    expect(text).toContain("| Latência p50 / p95 | 1200 ms / 2800 ms | - |");
    expect(text).not.toContain("Sem preço configurado");
    expect(text).not.toContain("últimos 7 dias");
  });

  it("sem preço e no modo gravado, diz isso em vez de inventar", () => {
    const op = operation(false);
    op.triage.latency_ms = { p50: null, p95: null };
    op.triage.outcomes = {};
    op.judge = null;
    const text = buildScorecard({ context: "main", report: report({ mode: "recorded", operation: op }) });
    expect(text).toContain("| Custo | sem preço | - |");
    expect(text).toContain("| Desfechos | - | - |");
    expect(text).toContain("| Latência p50 / p95 | - / - | - |");
    expect(text).toContain("Sem preço configurado: o custo fica de fora, nunca é inventado.");
    expect(text).toContain("Modo gravado: a latência é a da app");
    expect(text).not.toContain("### Gates");
    expect(text).not.toContain("O juiz, avaliado");
  });

  it("sem relatório, diz que não há; sem operação, não inventa a seção", () => {
    expect(buildScorecard({ context: "x" })).toContain("Sem relatório dos evals nesta rodada.");
    expect(buildScorecard({ context: "x", report: report({ operation: null }) })).not.toContain("### Operação");
    expect(buildScorecard({ context: "x", needs: allGreen })).not.toContain("Cobertura total");
  });

  it("a semana: o que cada gate barrou nos PRs", () => {
    const blocked = [
      { name: "gates", conclusion: "failure" },
      { name: "gates", conclusion: "success" },
      { name: "evals", conclusion: "success" },
      { name: "dependências", conclusion: null },
    ];
    const text = buildScorecard({ context: "semana 2026-W46", report: report(), blocked });
    expect(text).toContain("### O que os gates barraram nos últimos 7 dias");
    expect(text).toContain("| dependências | 1 | 0 |\n| evals | 1 | 0 |\n| gates | 2 | 1 |");
    expect(buildScorecard({ context: "semana", blocked: [] })).toContain("Nenhum PR rodou o CI na semana.");
  });
});

describe("inputFromArgs", () => {
  const files: Record<string, string> = {
    "needs.json": JSON.stringify(allGreen),
    "report.json": JSON.stringify(report()),
    "judge.json": JSON.stringify(judge),
    "cov.json": JSON.stringify({ total: { lines: { pct: 99 }, branches: { pct: 97 } } }),
    "jobs.json": "[]",
  };
  const read = (file: string) => files[file] ?? null;

  it("lê cada arquivo pelo nome do argumento", () => {
    const input = inputFromArgs(
      ["--context", "PR #3", "--needs", "needs.json", "--report", "report.json", "--judge", "judge.json", "--coverage", "cov.json", "--blocked", "jobs.json", "--out", "s.md"],
      read,
    );
    expect(input.context).toBe("PR #3");
    expect(input.out).toBe("s.md");
    expect(Object.keys(input.needs ?? {})).toHaveLength(4);
    expect([input.report?.cases, input.judge?.items, input.coverage?.total.lines.pct, input.blocked]).toEqual([15, 20, 99, []]);
  });

  it("arquivo que não existe vira ausência, e o contexto tem padrão", () => {
    const input = inputFromArgs(["--report", "nao-existe.json"], read);
    expect(input).toEqual({ context: "execução local" });
  });

  it("argumento sem valor ou sem -- é recusado dizendo o formato", () => {
    expect(() => inputFromArgs(["--context"], read)).toThrow(/Use --nome valor/);
    expect(() => inputFromArgs(["context", "x"], read)).toThrow(/perto de "context"/);
  });
});
