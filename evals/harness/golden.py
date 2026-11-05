"""O golden set: um relato por linha, com a resposta esperada."""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path

SEVERITIES = ["blocker", "critical", "major", "minor", "trivial"]
COMPONENTS = ["checkout", "catalog", "search", "auth", "payments", "notifications", "other"]

ROOT = Path(__file__).resolve().parents[2]
GOLDEN_FILE = ROOT / "evals" / "golden" / "triage.jsonl"


@dataclass(frozen=True)
class GoldenCase:
    id: str
    report: dict
    expected_severity: str
    expected_component: str
    tags: tuple[str, ...] = field(default_factory=tuple)


def parse_case(raw: dict) -> GoldenCase:
    """Valida um caso do golden set; um caso errado derruba o eval inteiro, de propósito."""
    expected = raw.get("expected", {})
    case_id = str(raw.get("id", "")).strip()
    if not case_id:
        raise ValueError("caso do golden set sem id")
    if expected.get("severity") not in SEVERITIES:
        raise ValueError(f"{case_id}: severidade esperada inválida: {expected.get('severity')!r}")
    if expected.get("component") not in COMPONENTS:
        raise ValueError(f"{case_id}: componente esperado inválido: {expected.get('component')!r}")
    report = raw.get("report")
    if not isinstance(report, dict) or not report.get("title") or not report.get("description"):
        raise ValueError(f"{case_id}: relato precisa de title e description")
    return GoldenCase(
        id=case_id,
        report=report,
        expected_severity=expected["severity"],
        expected_component=expected["component"],
        tags=tuple(raw.get("tags", [])),
    )


def load_golden(path: Path = GOLDEN_FILE) -> list[GoldenCase]:
    cases: list[GoldenCase] = []
    seen: set[str] = set()
    for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
        if not line.strip():
            continue
        try:
            raw = json.loads(line)
        except json.JSONDecodeError as error:
            raise ValueError(f"{path.name}:{number}: JSON inválido ({error.msg})") from error
        case = parse_case(raw)
        if case.id in seen:
            raise ValueError(f"{path.name}:{number}: id repetido: {case.id}")
        seen.add(case.id)
        cases.append(case)
    if not cases:
        raise ValueError(f"{path.name}: golden set vazio")
    return cases
