"""Regra 9: os workflows passam pelo actionlint. A reprodução é a falha de
04/11 (PR #8): um " #" dentro de uma expressão sem aspas virou comentário do
YAML, o ci.yml ficou inválido e nenhum gate rodou."""

import subprocess

from harness.golden import ROOT

BROKEN = """name: quebrado
on: pull_request
jobs:
  scorecard:
    runs-on: ubuntu-latest
    steps:
      - env:
          CONTEXT: ${{ format('PR #{0}', github.event.pull_request.number) }}
        run: echo "$CONTEXT"
"""


def actionlint(*args: str) -> subprocess.CompletedProcess:
    return subprocess.run(["sh", str(ROOT / "scripts" / "actionlint.sh"), *args], cwd=ROOT, capture_output=True, text=True)


def test_os_workflows_do_repositorio_passam():
    result = actionlint()
    assert result.returncode == 0, result.stdout + result.stderr


def test_o_comentario_que_corta_a_expressao_e_barrado(tmp_path):
    workflow = tmp_path / "quebrado.yml"
    workflow.write_text(BROKEN, encoding="utf-8")
    result = actionlint(str(workflow))
    assert result.returncode == 1
    assert "end of string literal" in result.stdout
