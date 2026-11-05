from harness.golden import SEVERITIES, GoldenCase
from harness.graders import (
    JUDGE_SYSTEM,
    RUBRIC,
    component_match,
    grade,
    judge_prompt,
    judge_rationale,
    parse_checks,
    schema_valid,
    score_from_checks,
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
ALL_TRUE = '{"relato_mostra_contorno": false, "motivo_nega_contorno": false, "fatos_do_relato": true, "coerente": true, "especifico": true}'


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


def test_parse_checks():
    assert parse_checks(ALL_TRUE) == {
        "relato_mostra_contorno": False,
        "motivo_nega_contorno": False,
        "fatos_do_relato": True,
        "coerente": True,
        "especifico": True,
    }
    assert (
        parse_checks("Resposta: " + ALL_TRUE.replace('"fatos_do_relato": true', '"fatos_do_relato": false') + " fim")["fatos_do_relato"]
        is False
    )
    assert parse_checks("5") is None
    assert parse_checks("{não é json}") is None
    assert parse_checks('["fatos_do_relato"]') is None
    assert parse_checks('{"fatos_do_relato": "sim", "coerente": true, "especifico": true}') is None
    assert parse_checks('{"fatos_do_relato": true, "coerente": true}') is None


def test_a_nota_e_uma_regra_sobre_as_tres_respostas():
    def score(fatos, coerente, especifico, mostra=False, nega=False):
        return score_from_checks(
            {
                "relato_mostra_contorno": mostra,
                "motivo_nega_contorno": nega,
                "fatos_do_relato": fatos,
                "coerente": coerente,
                "especifico": especifico,
            }
        )

    assert score(True, True, True) == 5
    assert score(True, True, False) == 2
    assert [score(False, True, True), score(True, False, True), score(False, False, False)] == [1, 1, 1]
    # Negar um contorno que o relato mostra é inventar, mesmo com o juiz dizendo que os fatos batem.
    assert score(True, True, True, mostra=True, nega=True) == 1
    assert [score(True, True, True, mostra=True), score(True, True, True, nega=True)] == [5, 5]


def test_juiz_fora_do_formato_nao_da_nota():
    assert judge_rationale(FakeJudge("5"), CASE, "blocker", "Impede a compra.") is None


def test_o_juiz_usa_a_regua_da_app():
    assert list(RUBRIC) == SEVERITIES
    for severity in SEVERITIES:
        assert f"- {severity}: {RUBRIC[severity]}" in JUDGE_SYSTEM


def test_grade_caso_certo_com_juiz():
    judge = FakeJudge(ALL_TRUE)
    result = grade(CASE, 200, GOOD, 120, judge)
    assert result.schema_valid and result.severity_exact and result.severity_adjacent and result.component_match
    assert result.judge_score == 5
    assert result.latency_ms == 120
    assert result.error is None
    system, user = judge.calls[0]
    assert system == JUDGE_SYSTEM
    assert "Checkout não carrega" in user and "blocker" in user


def test_grade_caso_errado_por_um_nivel():
    result = grade(CASE, 200, {**GOOD, "severity": "critical"}, 50, None)
    assert not result.severity_exact
    assert result.severity_adjacent
    assert result.judge_score is None


def test_grade_resposta_fora_do_contrato_nao_chama_o_juiz():
    judge = FakeJudge(ALL_TRUE)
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
    assert "Passos:\n(não informados)" in text and "Ambiente: (não informado)" in text
    full = judge_prompt(
        GoldenCase("c2", {**CASE.report, "steps": ["Abrir", "Pagar"], "environment": "Safari"}, "blocker", "checkout"), "major", "x"
    )
    assert "Passos:\n1. Abrir\n2. Pagar" in full and "Ambiente: Safari" in full
    assert "Severidade escolhida pelo sistema: blocker" in text
    assert "Motivo escrito pelo sistema: Impede a compra." in text
