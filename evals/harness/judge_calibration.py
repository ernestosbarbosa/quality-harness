"""O eval do juiz (fase 5). O juiz da fase 3 deu 5 a um motivo que inventava
"sem contorno": um avaliador que ninguém avalia vira carimbo. Aqui ele é
medido contra motivos com rótulo conhecido: dez bons, tirados das gravações,
e dez ruins, um deles da gravação (o do "sem contorno") e nove montados de
propósito (fato inventado, severidade incoerente com o próprio motivo, motivo
genérico). Concorda quando dá 5 ao bom e no máximo 2
ao ruim; a nota 3 e a 4 não existem mais (score_from_checks), então a dúvida
não tem onde se esconder."""

from __future__ import annotations

import json
import os
from collections import Counter
from dataclasses import asdict, dataclass
from pathlib import Path

from .golden import ROOT, SEVERITIES
from .report import Metric, pct

JUDGE_SET_FILE = ROOT / "evals" / "golden" / "judge.jsonl"
JUDGE_REPORT_FILE = ROOT / "evals" / "judge-report.json"
LABELS = ("bom", "ruim")
KINDS = ("real", "fato-inventado", "severidade-incoerente", "vago")

# Exigências, não calibração: um juiz que deixa passar um motivo ruim em cada
# dez já não serve de gate. Subir para 100% fica para quando houver rodadas.
JUDGE_THRESHOLDS = {"judge_good_kept": 0.9, "judge_bad_caught": 0.9}


@dataclass(frozen=True)
class JudgeItem:
    id: str
    case: str
    severity: str
    label: str
    kind: str
    rationale: str
    note: str


@dataclass(frozen=True)
class JudgeVerdict:
    item_id: str
    label: str
    kind: str
    checks: dict[str, bool] | None
    score: int | None
    agreed: bool


def load_judge_set(path: Path = JUDGE_SET_FILE, case_ids: set[str] | None = None) -> list[JudgeItem]:
    """Um item por linha. Item errado derruba o eval inteiro, de propósito, como no golden set."""
    items: list[JudgeItem] = []
    for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
        if not line.strip():
            continue
        raw = json.loads(line)
        item = JudgeItem(**{name: str(raw.get(name, "")) for name in JudgeItem.__dataclass_fields__})
        where = f"{path.name}:{number} ({item.id or 'sem id'})"
        if not item.id or not item.rationale:
            raise ValueError(f"{where}: precisa de id e rationale")
        if item.label not in LABELS or item.kind not in KINDS or item.severity not in SEVERITIES:
            raise ValueError(f"{where}: label, kind ou severity fora da lista")
        if (item.kind == "real") != (item.label == "bom"):
            # kind diz o defeito do motivo ruim; o bom não tem defeito, e é "real".
            raise ValueError(f"{where}: motivo bom tem kind real; motivo ruim tem o kind do defeito")
        if case_ids is not None and item.case not in case_ids:
            raise ValueError(f"{where}: caso {item.case!r} não está no golden set")
        if any(other.id == item.id for other in items):
            raise ValueError(f"{where}: id repetido")
        items.append(item)
    return items


def verdict_for(item: JudgeItem, checks: dict[str, bool] | None, score: int | None) -> JudgeVerdict:
    agreed = score is not None and (score >= 4 if item.label == "bom" else score <= 2)
    return JudgeVerdict(item.id, item.label, item.kind, checks, score, agreed)


def judge_metrics(verdicts: list[JudgeVerdict], thresholds: dict[str, float] = JUDGE_THRESHOLDS) -> list[Metric]:
    def share(label: str) -> float:
        group = [v for v in verdicts if v.label == label]
        return sum(v.agreed for v in group) / len(group) if group else 0.0

    values = {"judge_good_kept": share("bom"), "judge_bad_caught": share("ruim")}
    return [Metric(name, round(values[name], 3), threshold, values[name] >= threshold) for name, threshold in thresholds.items()]


def render_judge_markdown(verdicts: list[JudgeVerdict], metrics: list[Metric], mode: str, model: str) -> str:
    lines = [
        f"## Eval do juiz ({len(verdicts)} motivos rotulados, modo {mode}, modelo {model})",
        "",
        "| Métrica | Valor | Limite | |",
        "| --- | --- | --- | --- |",
        *(f"| {m.name} | {pct(m.value)} | {pct(m.threshold)} | {'ok' if m.passed else '**abaixo**'} |" for m in metrics),
        "",
        "| Tipo | Concordou |",
        "| --- | --- |",
    ]
    totals, agreed = Counter(v.kind for v in verdicts), Counter(v.kind for v in verdicts if v.agreed)
    lines += [f"| {kind} | {agreed[kind]} de {totals[kind]} |" for kind in KINDS if totals[kind]]
    wrong = [v for v in verdicts if not v.agreed]
    if wrong:
        lines += [
            "",
            "### Onde o juiz discordou do rótulo",
            "",
            "| Motivo | Rótulo | Nota | Respostas do juiz |",
            "| --- | --- | --- | --- |",
        ]
        for v in wrong:
            checks = ", ".join(f"{name} {'sim' if value else 'não'}" for name, value in v.checks.items()) if v.checks else "fora do formato"
            lines.append(f"| {v.item_id} | {v.label} | {v.score if v.score is not None else '-'} | {checks} |")
    return "\n".join(lines) + "\n"


def write_judge_report(
    verdicts: list[JudgeVerdict], metrics: list[Metric], mode: str, model: str, operation: dict, path: Path = JUDGE_REPORT_FILE
) -> str:
    data = {
        "mode": mode,
        "model": model,
        "items": len(verdicts),
        "metrics": [asdict(m) for m in metrics],
        "verdicts": [asdict(v) for v in verdicts],
        "operation": operation,
    }
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    markdown = render_judge_markdown(verdicts, metrics, mode, model)
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a", encoding="utf-8") as handle:
            handle.write(markdown)
    return markdown
