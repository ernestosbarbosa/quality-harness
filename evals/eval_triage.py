"""O eval da triagem: cada caso do golden set passa pela app de verdade; os
graders dizem o que saiu certo; no fim, as taxas são comparadas com os
limites. Um caso errado não derruba o eval sozinho; a taxa abaixo do limite,
sim.

    python -m pytest evals/eval_triage.py          # modo gravado, sem rede
    LLM_MODE=record python -m pytest evals/eval_triage.py   # grava (ANTHROPIC_API_KEY ou OPENAI_API_KEY no ambiente)
    LLM_MODE=live   python -m pytest evals/eval_triage.py   # ao vivo

O provedor vem de LLM_PROVIDER ou da chave presente (src/llm/providers.json).
"""

from __future__ import annotations

import pytest

from harness.app import TriageApp
from harness.golden import load_golden
from harness.graders import CaseResult, grade
from harness.llm import client_from_settings, settings_from_env
from harness.report import failures, metrics_for, write_report

GOLDEN = load_golden()
SETTINGS = settings_from_env()


@pytest.fixture(scope="session")
def app():
    with TriageApp(SETTINGS.as_env()) as running:
        yield running


@pytest.fixture(scope="session")
def judge():
    return client_from_settings(SETTINGS)


@pytest.fixture(scope="session")
def results() -> list[CaseResult]:
    return []


@pytest.fixture(scope="session")
def answered_by() -> set[str]:
    """Os modelos que de fato responderam. No modo gravado, o das gravações, não o configurado."""
    return set()


@pytest.mark.parametrize("case", GOLDEN, ids=[case.id for case in GOLDEN])
def test_case(case, app, judge, results, answered_by):
    call = app.triage(case.report)
    if isinstance(call.body.get("model"), str):
        answered_by.add(call.body["model"])
    result = grade(case, call.status, call.body, call.latency_ms, judge)
    results.append(result)
    assert result.error is None, result.error
    assert result.schema_valid, f"{case.id}: resposta fora do contrato: {call.body}"


def test_thresholds(results, answered_by):
    assert results, "nenhum caso avaliado"
    metrics = metrics_for(results)
    model = ", ".join(sorted(answered_by)) or SETTINGS.model
    markdown = write_report(results, metrics, SETTINGS.mode, model)
    print("\n" + markdown)
    assert not failures(metrics), "\n".join(failures(metrics))
