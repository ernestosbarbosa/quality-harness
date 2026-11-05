from harness.golden import GoldenCase
from harness.graders import (
    component_match,
    grade,
    judge_prompt,
    parse_score,
    schema_valid,
    severity_adjacent,
    severity_exact,
)
from harness.llm import LlmResponse

CASE = GoldenCase(
    id="c1",
    report={"title": "Checkout não carrega", "description": "Tela branca para todos"},
    expected_severity="blocker",
    expected_component="checkout",
    tags=("blocker",),
)

GOOD = {"severity": "blocker", "component": "checkout", "rationale": "Impede a compra para todos."}


class FakeJudge:
    name = "fake"

    def __init__(self, text: str) -> None:
        self.text = text
        self.calls: list[tuple[str, str]] = []

    def complete(self, system: str, user: str, max_tokens: int = 300) -> LlmResponse:
        self.calls.append((system, user))
        return LlmResponse(text=self.text, model="fake")


def test_schema_valid():
    assert schema_valid(GOOD)
    assert not schema_valid({**GOOD, "severity": "urgente"})
    assert not schema_valid({**GOOD, "component": "carrinho"})
    assert not schema_valid({**GOOD, "rationale": "  "})
    assert not schema_valid({})


def test_severidade_exata_e_adjacente():
    assert severity_exact("major", "major")
    assert not severity_exact("major", "minor")
    assert severity_adjacent("major", "critical")
    assert severity_adjacent("major", "minor")
    assert not severity_adjacent("major", "trivial")
    assert not severity_adjacent("major", None)
    assert not severity_adjacent("major", "urgente")


def test_component_match():
    assert component_match("auth", "auth")
    assert not component_match("auth", "other")
    assert not component_match("auth", None)


def test_parse_score():
    assert parse_score("4") == 4
    assert parse_score("Nota: 5.") == 5
    assert parse_score("não sei") is None
    assert parse_score("9") is None


def test_grade_caso_certo_com_juiz():
    judge = FakeJudge("5")
    result = grade(CASE, 200, GOOD, 120, judge)
    assert result.schema_valid and result.severity_exact and result.severity_adjacent and result.component_match
    assert result.judge_score == 5
    assert result.latency_ms == 120
    assert result.error is None
    system, user = judge.calls[0]
    assert "nota de 1 a 5" in system.lower()
    assert "Checkout não carrega" in user and "blocker" in user


def test_grade_caso_errado_por_um_nivel():
    result = grade(CASE, 200, {**GOOD, "severity": "critical"}, 50, None)
    assert not result.severity_exact
    assert result.severity_adjacent
    assert result.judge_score is None


def test_grade_resposta_fora_do_contrato_nao_chama_o_juiz():
    judge = FakeJudge("5")
    result = grade(CASE, 200, {"severity": "urgente"}, 50, judge)
    assert not result.schema_valid
    assert result.severity is None
    assert judge.calls == []


def test_grade_erro_http_guarda_a_causa():
    result = grade(CASE, 500, {"error": "Falha interna", "detail": "Sem gravação"}, 10, None)
    assert result.error == "HTTP 500: Falha interna Sem gravação"
    assert not result.schema_valid


def test_judge_prompt_leva_relato_severidade_e_motivo():
    text = judge_prompt(CASE, "blocker", "Impede a compra.")
    assert "Título: Checkout não carrega" in text
    assert "Severidade escolhida pelo sistema: blocker" in text
    assert "Motivo escrito pelo sistema: Impede a compra." in text
