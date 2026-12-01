"""Agrega os resultados em métricas, compara com os limites e escreve o
relatório: JSON para máquinas, Markdown para o resumo do job no Actions."""

from __future__ import annotations

import json
import os
from dataclasses import asdict, dataclass
from pathlib import Path

from .golden import ROOT
from .graders import CaseResult

# Calibrados em 04/11 com quatro rodadas reais do gpt-4.1-mini (a gravação e
# três ao vivo), reavaliadas com o golden set de hoje. A regra: o limite fica um
# caso abaixo da pior rodada (1/15 ≈ 0,067), para a variação do modelo não
# deixar o eval vermelho e uma piora de dois casos deixar. Trocou de modelo,
# calibra de novo. Cada mudança aqui é um commit com o motivo; um limite que
# só desce é um gate sendo desligado aos poucos. Ver docs/fases/03-evals.md.
THRESHOLDS = {
    "schema_valid": 1.0,  # contrato: sem folga
    "severity_exact": 0.73,  # pior rodada 12/15; o limite aceita 11
    "severity_adjacent": 0.93,  # pior rodada 15/15; o limite aceita 14
    "component_match": 0.86,  # pior rodada 14/15; o limite aceita 13
    "judge_mean": 4.5,  # 4,93 nas quatro rodadas: o juiz está no teto; a exceção à regra está na doc
}

REPORT_FILE = ROOT / "evals" / "report.json"


@dataclass(frozen=True)
class Metric:
    name: str
    value: float
    threshold: float
    passed: bool


def rate(results: list[CaseResult], attribute: str) -> float:
    if not results:
        return 0.0
    return sum(1 for r in results if getattr(r, attribute)) / len(results)


def judge_mean(results: list[CaseResult]) -> float | None:
    scores = [r.judge_score for r in results if r.judge_score is not None]
    return sum(scores) / len(scores) if scores else None


def metrics_for(results: list[CaseResult], thresholds: dict[str, float] = THRESHOLDS) -> list[Metric]:
    values: dict[str, float | None] = {
        "schema_valid": rate(results, "schema_valid"),
        "severity_exact": rate(results, "severity_exact"),
        "severity_adjacent": rate(results, "severity_adjacent"),
        "component_match": rate(results, "component_match"),
        "judge_mean": judge_mean(results),
    }
    metrics: list[Metric] = []
    for name, threshold in thresholds.items():
        value = values[name]
        if value is None:
            continue  # sem juiz nesta rodada: a métrica não entra, e o relatório diz isso
        metrics.append(Metric(name=name, value=round(value, 3), threshold=threshold, passed=value >= threshold))
    return metrics


def failures(metrics: list[Metric]) -> list[str]:
    return [f"{m.name}: {m.value} abaixo do limite {m.threshold}" for m in metrics if not m.passed]


def pct(value: float) -> str:
    return f"{value * 100:.0f}%"


def tokens(value: int) -> str:
    return f"{value:,}".replace(",", ".")


def usd(value: float | None, digits: int = 4) -> str:
    return "sem preço" if value is None else f"US$ {value:.{digits}f}"


def render_operation(operation: dict, mode: str) -> list[str]:
    """A operação da rodada em Markdown: o que a triagem e o juiz gastaram."""
    triage, judge = operation["triage"], operation["judge"]
    latency = {name: "-" if value is None else f"{value} ms" for name, value in triage["latency_ms"].items()}
    outcomes = ", ".join(f"{name} {count}" for name, count in triage["outcomes"].items()) or "-"
    judge_cost = usd(judge["cost_usd"]) if judge else "-"
    triage_cost = usd(triage["cost_usd"])
    if triage["cost_per_call_usd"] is not None:
        triage_cost += f" ({usd(triage['cost_per_call_usd'], 5)} por chamada)"
    lines = [
        "",
        "### Operação",
        "",
        "| | Triagem | Juiz |",
        "| --- | --- | --- |",
        f"| Chamadas | {triage['calls']} | {judge['calls'] if judge else '-'} |",
        f"| Desfechos | {outcomes} | - |",
        f"| Novas tentativas | {triage['retried']} ({pct(triage['retry_rate'])}) | - |",
        f"| Tokens, entrada / saída | {tokens(triage['input_tokens'])} / {tokens(triage['output_tokens'])} | "
        + (f"{tokens(judge['input_tokens'])} / {tokens(judge['output_tokens'])} |" if judge else "- |"),
        f"| Custo | {triage_cost} | {judge_cost} |",
        f"| Latência p50 / p95 | {latency['p50']} / {latency['p95']} | - |",
        f"| Marcadas como possível injeção | {triage['flagged']} | - |",
    ]
    if not operation["priced"]:
        lines += ["", "Sem preço configurado (`LLM_PRICE_INPUT_USD_PER_MTOK` e `LLM_PRICE_OUTPUT_USD_PER_MTOK`): o custo fica de fora."]
    if mode == "recorded":
        lines += ["", "No modo gravado, a latência é a da app respondendo das gravações, sem o modelo; a do modelo aparece ao vivo."]
    return lines


def render_markdown(results: list[CaseResult], metrics: list[Metric], mode: str, model: str, operation: dict | None = None) -> str:
    lines = [
        f"## Evals da triagem ({len(results)} casos, modo {mode}, modelo {model})",
        "",
        "| Métrica | Valor | Limite | |",
        "| --- | --- | --- | --- |",
    ]
    for m in metrics:
        shown = f"{m.value:.2f}" if m.name == "judge_mean" else pct(m.value)
        limit = f"{m.threshold:.2f}" if m.name == "judge_mean" else pct(m.threshold)
        lines.append(f"| {m.name} | {shown} | {limit} | {'ok' if m.passed else '**abaixo**'} |")
    if not any(m.name == "judge_mean" for m in metrics):
        lines.append("")
        lines.append("Sem juiz nesta rodada: nenhum caso recebeu nota.")
    wrong = [r for r in results if not (r.severity_exact and r.component_match)]
    if wrong:
        lines += ["", "### Casos fora do esperado", "", "| Caso | Esperado | Obtido | Juiz | Erro |", "| --- | --- | --- | --- | --- |"]
        for r in wrong:
            got = f"{r.severity} / {r.component}" if r.severity else "-"
            lines.append(
                f"| {r.case_id} | {r.expected_severity} / {r.expected_component} | {got} | {r.judge_score or '-'} | {r.error or ''} |"
            )
    if operation is not None:
        lines += render_operation(operation, mode)
    return "\n".join(lines) + "\n"


def write_report(
    results: list[CaseResult], metrics: list[Metric], mode: str, model: str, path: Path = REPORT_FILE, operation: dict | None = None
) -> str:
    data = {
        "mode": mode,
        "model": model,
        "cases": len(results),
        "metrics": [asdict(m) for m in metrics],
        "results": [asdict(r) for r in results],
        "operation": operation,
    }
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    markdown = render_markdown(results, metrics, mode, model, operation)
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a", encoding="utf-8") as handle:
            handle.write(markdown)
    return markdown
