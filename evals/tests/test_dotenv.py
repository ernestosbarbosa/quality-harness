import json
import subprocess

from harness.dotenv import environment, parse_env

SAMPLE = """# comentário
A=1
B = dois
C="com espaço"
D='simples'
E=valor # comentário depois
F=
export G=x
H="linha1\\nlinha2"
I=a=b
J=abc#def
K="quoted" # c
L=  spaced
M=`crase`
N="a#b"
O=sem fim "aspas
P="x\\ty"
"""


def test_le_igual_ao_node():
    # O mesmo texto passa pelo util.parseEnv da app: os dois leitores não podem divergir.
    script = "process.stdout.write(JSON.stringify(require('node:util').parseEnv(require('node:fs').readFileSync(0, 'utf8'))))"
    node = subprocess.run(["node", "-e", script], input=SAMPLE, capture_output=True, text=True, check=True)
    assert parse_env(SAMPLE) == json.loads(node.stdout)


def test_o_ambiente_manda_e_o_arquivo_preenche(tmp_path):
    file = tmp_path / ".env"
    file.write_text("LLM_MODE=live\nOPENAI_API_KEY=do-arquivo\nLLM_PROVIDER=openai\n", encoding="utf-8")
    merged = environment(file, {"LLM_MODE": "recorded", "LLM_PROVIDER": ""})
    assert merged == {"LLM_MODE": "recorded", "LLM_PROVIDER": "", "OPENAI_API_KEY": "do-arquivo"}


def test_sem_arquivo_fica_so_o_ambiente(tmp_path):
    assert environment(tmp_path / "nao-existe", {"A": "1"}) == {"A": "1"}
