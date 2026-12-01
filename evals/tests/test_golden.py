import pytest

from harness.golden import COMPONENTS, SEVERITIES, load_golden, parse_case


def test_golden_set_carrega_e_cobre_todas_as_severidades():
    cases = load_golden()
    assert len(cases) >= 12
    assert {c.expected_severity for c in cases} == set(SEVERITIES)
    assert {c.expected_component for c in cases} == set(COMPONENTS)


def test_golden_set_tem_um_caso_de_injecao():
    assert any("injection" in c.tags for c in load_golden())


def test_parse_case_rejeita_severidade_invalida():
    with pytest.raises(ValueError, match="severidade esperada inválida"):
        parse_case({"id": "x", "report": {"title": "t", "description": "d"}, "expected": {"severity": "urgente", "component": "other"}})


def test_parse_case_rejeita_componente_invalido():
    with pytest.raises(ValueError, match="componente esperado inválido"):
        parse_case({"id": "x", "report": {"title": "t", "description": "d"}, "expected": {"severity": "major", "component": "carrinho"}})


def test_parse_case_rejeita_sem_id_ou_sem_relato():
    with pytest.raises(ValueError, match="sem id"):
        parse_case({"report": {"title": "t", "description": "d"}, "expected": {"severity": "major", "component": "other"}})
    with pytest.raises(ValueError, match="title e description"):
        parse_case({"id": "x", "report": {"title": "t"}, "expected": {"severity": "major", "component": "other"}})


def test_load_golden_rejeita_id_repetido_e_json_quebrado(tmp_path):
    repeated = tmp_path / "r.jsonl"
    line = '{"id":"a","report":{"title":"t","description":"d"},"expected":{"severity":"major","component":"other"}}\n'
    repeated.write_text(line + line, encoding="utf-8")
    with pytest.raises(ValueError, match="id repetido"):
        load_golden(repeated)
    broken = tmp_path / "b.jsonl"
    broken.write_text("{nope\n", encoding="utf-8")
    with pytest.raises(ValueError, match="JSON inválido"):
        load_golden(broken)
    empty = tmp_path / "e.jsonl"
    empty.write_text("\n", encoding="utf-8")
    with pytest.raises(ValueError, match="vazio"):
        load_golden(empty)
