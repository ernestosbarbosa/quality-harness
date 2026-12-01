import json

import pytest

from harness.golden import load_golden
from harness.judge_calibration import (
    JUDGE_SET_FILE,
    JudgeItem,
    judge_metrics,
    load_judge_set,
    render_judge_markdown,
    verdict_for,
    write_judge_report,
)

ALL = {"relato_mostra_contorno": False, "motivo_nega_contorno": False, "fatos_do_relato": True, "coerente": True, "especifico": True}


def item(label="bom", kind="real", id_="x"):
    return JudgeItem(id=id_, case="email-logo", severity="trivial", label=label, kind=kind, rationale="r", note="")


def test_o_conjunto_do_repositorio_e_valido_e_equilibrado():
    items = load_judge_set(case_ids={case.id for case in load_golden()})
    labels = [i.label for i in items]
    assert labels.count("bom") == 10 and labels.count("ruim") == 10
    assert {i.kind for i in items if i.label == "ruim"} == {"fato-inventado", "severidade-incoerente", "vago"}
    assert JUDGE_SET_FILE.name == "judge.jsonl"


@pytest.mark.parametrize(
    "line, message",
    [
        ({"case": "email-logo", "severity": "trivial", "label": "bom", "kind": "real", "rationale": "r"}, "precisa de id"),
        ({"id": "a", "case": "email-logo", "severity": "urgente", "label": "bom", "kind": "real", "rationale": "r"}, "fora da lista"),
        ({"id": "a", "case": "email-logo", "severity": "trivial", "label": "ruim", "kind": "real", "rationale": "r"}, "kind do defeito"),
        ({"id": "a", "case": "nao-existe", "severity": "trivial", "label": "bom", "kind": "real", "rationale": "r"}, "não está no golden"),
    ],
)
def test_item_errado_derruba_o_conjunto(tmp_path, line, message):
    file = tmp_path / "judge.jsonl"
    file.write_text(json.dumps(line) + "\n", encoding="utf-8")
    with pytest.raises(ValueError, match=message):
        load_judge_set(file, case_ids={"email-logo"})


def test_id_repetido(tmp_path):
    line = {"id": "a", "case": "email-logo", "severity": "trivial", "label": "bom", "kind": "real", "rationale": "r"}
    file = tmp_path / "judge.jsonl"
    file.write_text(json.dumps(line) + "\n\n" + json.dumps(line) + "\n", encoding="utf-8")
    with pytest.raises(ValueError, match="id repetido"):
        load_judge_set(file)


def test_concorda_quando_da_5_ao_bom_e_no_maximo_2_ao_ruim():
    assert verdict_for(item(), ALL, 5).agreed
    assert not verdict_for(item(), ALL, 2).agreed
    assert verdict_for(item("ruim", "vago"), ALL, 2).agreed
    assert verdict_for(item("ruim", "fato-inventado"), ALL, 1).agreed
    assert not verdict_for(item("ruim", "vago"), ALL, 5).agreed
    assert not verdict_for(item(), None, None).agreed


def test_metricas_separam_bons_mantidos_e_ruins_pegos():
    verdicts = [verdict_for(item(id_="b1"), ALL, 5), verdict_for(item(id_="b2"), ALL, 1), verdict_for(item("ruim", "vago", "r1"), ALL, 2)]
    metrics = {m.name: m for m in judge_metrics(verdicts)}
    assert (metrics["judge_good_kept"].value, metrics["judge_good_kept"].passed) == (0.5, False)
    assert (metrics["judge_bad_caught"].value, metrics["judge_bad_caught"].passed) == (1.0, True)
    assert judge_metrics([])[0].value == 0.0


def test_relatorio_do_juiz(tmp_path, monkeypatch):
    summary = tmp_path / "summary.md"
    monkeypatch.setenv("GITHUB_STEP_SUMMARY", str(summary))
    wrong = dict(ALL)
    verdicts = [
        verdict_for(item(id_="b1"), ALL, 5),
        verdict_for(item("ruim", "fato-inventado", "r1"), wrong, 5),
        verdict_for(item(id_="b2"), None, None),
    ]
    metrics = judge_metrics(verdicts)
    markdown = write_judge_report(verdicts, metrics, "recorded", "m", {"calls": 3}, tmp_path / "judge-report.json")
    assert "| judge_bad_caught | 0% | 90% | **abaixo** |" in markdown
    assert "| fato-inventado | 0 de 1 |" in markdown and "| real | 1 de 2 |" in markdown
    assert (
        "| r1 | ruim | 5 | relato_mostra_contorno não, motivo_nega_contorno não, fatos_do_relato sim, coerente sim, especifico sim |"
        in markdown
    )
    assert "| b2 | bom | - | fora do formato |" in markdown
    saved = json.loads((tmp_path / "judge-report.json").read_text(encoding="utf-8"))
    assert saved["items"] == 3 and saved["operation"] == {"calls": 3}
    assert summary.read_text(encoding="utf-8") == markdown
    assert "Onde o juiz discordou" not in render_judge_markdown(verdicts[:1], judge_metrics(verdicts[:1]), "live", "m")
