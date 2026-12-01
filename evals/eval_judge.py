"""O eval do juiz: o juiz que dá nota aos motivos da triagem também é avaliado,
contra motivos com rótulo conhecido (evals/golden/judge.jsonl). Um item em que
o juiz discorda não derruba o eval sozinho; a taxa abaixo do limite, sim.

    python -m pytest evals/eval_judge.py          # modo gravado, sem rede
    LLM_MODE=record python -m pytest evals/eval_judge.py   # grava (npm run llm:record grava os dois evals)
"""

from __future__ import annotations

import pytest

from harness.dotenv import environment
from harness.golden import load_golden
from harness.graders import judge_checks, score_from_checks
from harness.judge_calibration import judge_metrics, load_judge_set, verdict_for, write_judge_report
from harness.llm import auth_failure_message, client_from_settings, is_auth_error, missing_key_message, settings_from_env
from harness.operation import MeteredClient, operation_from, pricing_from_env
from harness.report import failures

ENV = environment()
SETTINGS = settings_from_env(ENV)
CASES = {case.id: case for case in load_golden()}
ITEMS = load_judge_set(case_ids=set(CASES))

if problem := missing_key_message(SETTINGS):
    pytest.exit(problem, returncode=2)


@pytest.fixture(scope="session")
def judge():
    return MeteredClient(client_from_settings(SETTINGS))


@pytest.fixture(scope="session")
def verdicts() -> list:
    return []


@pytest.mark.parametrize("item", ITEMS, ids=[item.id for item in ITEMS])
def test_item(item, judge, verdicts):
    try:
        checks = judge_checks(judge, CASES[item.case], item.severity, item.rationale)
    except Exception as error:
        if is_auth_error(error):
            pytest.exit(auth_failure_message(SETTINGS, str(error)), returncode=2)
        raise
    verdicts.append(verdict_for(item, checks, score_from_checks(checks) if checks else None))
    assert checks is not None, f"{item.id}: a resposta do juiz saiu fora do formato"


def test_judge_thresholds(verdicts, judge):
    assert verdicts, "nenhum motivo avaliado"
    metrics = judge_metrics(verdicts)
    model = ", ".join(sorted(judge.models)) or SETTINGS.model
    operation = operation_from([], judge, pricing_from_env(ENV))["judge"]
    markdown = write_judge_report(verdicts, metrics, SETTINGS.mode, model, operation)
    print("\n" + markdown)
    assert not failures(metrics), "\n".join(failures(metrics))
