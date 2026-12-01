from harness.graders import CaseResult
from harness.report import failures, judge_mean, metrics_for, rate, render_markdown, write_report


def result(case_id: str, exact: bool, adjacent: bool, component: bool, score: int | None = None, valid: bool = True) -> CaseResult:
    return CaseResult(
        case_id=case_id,
        expected_severity="major",
        expected_component="auth",
        severity="major" if exact else "trivial",
        component="auth" if component else "other",
        rationale="x",
        schema_valid=valid,
        severity_exact=exact,
        severity_adjacent=adjacent,
        component_match=component,
        judge_score=score,
        latency_ms=1,
        tags=(),
    )


RESULTS = [
    result("a", True, True, True, 5),
    result("b", True, True, True, 4),
    result("c", False, True, True, 3),
    result("d", False, False, False, 2),
]


def test_rate_e_media_do_juiz():
    assert rate(RESULTS, "severity_exact") == 0.5
    assert rate(RESULTS, "severity_adjacent") == 0.75
    assert rate([], "severity_exact") == 0.0
    assert judge_mean(RESULTS) == 3.5
    assert judge_mean([result("a", True, True, True)]) is None


def test_metricas_contra_limites():
    metrics = {m.name: m for m in metrics_for(RESULTS, {"severity_exact": 0.4, "severity_adjacent": 0.9, "judge_mean": 3.5})}
    assert metrics["severity_exact"].passed
    assert not metrics["severity_adjacent"].passed
    assert metrics["judge_mean"].passed
    assert failures(list(metrics.values())) == ["severity_adjacent: 0.75 abaixo do limite 0.9"]


def test_sem_juiz_a_metrica_fica_de_fora():
    names = [m.name for m in metrics_for([result("a", True, True, True)], {"severity_exact": 0.5, "judge_mean": 3.5})]
    assert names == ["severity_exact"]


def test_markdown_lista_metricas_e_casos_errados():
    metrics = metrics_for(RESULTS, {"severity_exact": 0.8, "judge_mean": 3.0})
    text = render_markdown(RESULTS, metrics, "recorded", "m")
    assert "| severity_exact | 50% | 80% | **abaixo** |" in text
    assert "| judge_mean | 3.50 | 3.00 | ok |" in text
    assert "| c | major / auth | trivial / auth | 3 |" in text
    assert "| a |" not in text


def test_write_report_grava_json_e_resumo(tmp_path, monkeypatch):
    summary = tmp_path / "summary.md"
    monkeypatch.setenv("GITHUB_STEP_SUMMARY", str(summary))
    target = tmp_path / "report.json"
    markdown = write_report(RESULTS, metrics_for(RESULTS, {"severity_exact": 0.4}), "live", "m", target)
    assert target.exists()
    assert '"cases": 4' in target.read_text(encoding="utf-8")
    assert summary.read_text(encoding="utf-8") == markdown
