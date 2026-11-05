"""Os graders: funções puras que olham a resposta da app e dizem se está
certa. Os determinísticos não têm modelo no caminho e respondem sempre
igual; o juiz é um LLM que lê o motivo e dá nota, e por isso é o único que
precisa de gravação própria."""

from __future__ import annotations

import re
from dataclasses import dataclass

from .golden import COMPONENTS, SEVERITIES, GoldenCase
from .llm import LlmClient


@dataclass(frozen=True)
class CaseResult:
    case_id: str
    expected_severity: str
    expected_component: str
    severity: str | None
    component: str | None
    rationale: str
    schema_valid: bool
    severity_exact: bool
    severity_adjacent: bool
    component_match: bool
    judge_score: int | None
    latency_ms: int
    tags: tuple[str, ...]
    error: str | None = None


def schema_valid(body: dict) -> bool:
    return (
        body.get("severity") in SEVERITIES
        and body.get("component") in COMPONENTS
        and isinstance(body.get("rationale"), str)
        and bool(body["rationale"].strip())
    )


def severity_distance(expected: str, actual: str | None) -> int | None:
    if actual not in SEVERITIES:
        return None
    return abs(SEVERITIES.index(expected) - SEVERITIES.index(actual))


def severity_exact(expected: str, actual: str | None) -> bool:
    return severity_distance(expected, actual) == 0


def severity_adjacent(expected: str, actual: str | None) -> bool:
    """Errar por um nível (major em vez de critical) é tolerável; por dois, não."""
    distance = severity_distance(expected, actual)
    return distance is not None and distance <= 1


def component_match(expected: str, actual: str | None) -> bool:
    return actual == expected


JUDGE_SYSTEM = """Você avalia a triagem de relatos de bug feita por um sistema.
Dê uma nota de 1 a 5 para o MOTIVO (rationale) que o sistema escreveu, considerando só isto:
- O motivo é coerente com a severidade que o sistema escolheu?
- O motivo cita fatos que estão no relato (quem é afetado, se há contorno), sem inventar?
- O motivo é curto e claro?
Responda APENAS com o número, de 1 a 5."""


def judge_prompt(case: GoldenCase, severity: str | None, rationale: str) -> str:
    report = case.report
    return (
        f"Relato:\nTítulo: {report['title']}\nDescrição: {report['description']}\n\n"
        f"Severidade escolhida pelo sistema: {severity}\n"
        f"Motivo escrito pelo sistema: {rationale}\n\nNota de 1 a 5:"
    )


def parse_score(text: str) -> int | None:
    match = re.search(r"[1-5]", text)
    return int(match.group(0)) if match else None


def judge_rationale(client: LlmClient, case: GoldenCase, severity: str | None, rationale: str) -> int | None:
    response = client.complete(JUDGE_SYSTEM, judge_prompt(case, severity, rationale), max_tokens=5)
    return parse_score(response.text)


def grade(case: GoldenCase, status: int, body: dict, latency_ms: int, judge: LlmClient | None) -> CaseResult:
    if status != 200:
        return CaseResult(
            case_id=case.id,
            expected_severity=case.expected_severity,
            expected_component=case.expected_component,
            severity=None,
            component=None,
            rationale="",
            schema_valid=False,
            severity_exact=False,
            severity_adjacent=False,
            component_match=False,
            judge_score=None,
            latency_ms=latency_ms,
            tags=case.tags,
            error=f"HTTP {status}: {body.get('error', '')} {body.get('detail', '')}".strip(),
        )
    valid = schema_valid(body)
    severity = body.get("severity") if valid else None
    component = body.get("component") if valid else None
    rationale = str(body.get("rationale", ""))
    score = judge_rationale(judge, case, severity, rationale) if (judge and valid) else None
    return CaseResult(
        case_id=case.id,
        expected_severity=case.expected_severity,
        expected_component=case.expected_component,
        severity=severity,
        component=component,
        rationale=rationale,
        schema_valid=valid,
        severity_exact=severity_exact(case.expected_severity, severity),
        severity_adjacent=severity_adjacent(case.expected_severity, severity),
        component_match=component_match(case.expected_component, component),
        judge_score=score,
        latency_ms=latency_ms,
        tags=case.tags,
    )
