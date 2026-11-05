"""O eval da triagem: cada caso do golden set passa pela app de verdade; os
graders dizem o que saiu certo; no fim, as taxas são comparadas com os
limites. Um caso errado não derruba o eval sozinho; a taxa abaixo do limite,
sim.

    python -m pytest evals/eval_triage.py          # modo gravado, sem rede
    LLM_MODE=record ANTHROPIC_API_KEY=... python -m pytest evals/eval_triage.py   # grava
    LLM_MODE=live   ANTHROPIC_API_KEY=... python -m pytest evals/eval_triage.py   # ao vivo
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


@pytest.mark.parametrize("case", GOLDEN, ids=[case.id for case in GOLDEN])
def test_case(case, app, judge, results):
    call = app.triage(case.report)
    result = grade(case, call.status, call.body, call.latency_ms, judge)
    results.append(result)
    assert result.error is None, result.error
    assert result.schema_valid, f"{case.id}: resposta fora do contrato: {call.body}"


def test_thresholds(results):
    assert results, "nenhum caso avaliado"
    metrics = metrics_for(results)
    markdown = write_report(results, metrics, SETTINGS.mode, SETTINGS.model)
    print("\n" + markdown)
    assert not failures(metrics), "\n".join(failures(metrics))
