"""O eval para na primeira chamada quando a chave falta ou é recusada: uma
mensagem só, com onde procurar, em vez de quinze falhas iguais e métricas
zeradas (a falha de 04/11 que originou a fase 5 nesse ponto)."""

import json
import os
import subprocess
import sys
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

from harness.golden import ROOT
from harness.llm import auth_failure_message, missing_key_message, settings_from_env


def run_eval(env: dict[str, str], tmp_path) -> subprocess.CompletedProcess:
    clean = {k: v for k, v in os.environ.items() if not k.endswith("_API_KEY") and not k.endswith("_BASE_URL") and not k.startswith("LLM_")}
    # Chaves vazias, e não ausentes: o ambiente manda sobre o .env, então um .env com chave de verdade
    # na máquina de quem roda não transforma este teste numa chamada paga.
    blank = {"ANTHROPIC_API_KEY": "", "OPENAI_API_KEY": "", "ANTHROPIC_BASE_URL": "", "OPENAI_BASE_URL": ""}
    local = {"NO_PROXY": "127.0.0.1", "no_proxy": "127.0.0.1"}
    merged = {**clean, **blank, **local, "LLM_FIXTURES_DIR": str(tmp_path / "fixtures"), **env}
    return subprocess.run(
        [sys.executable, "-m", "pytest", "evals/eval_triage.py", "-q", "-p", "no:cacheprovider"],
        cwd=ROOT,
        env=merged,
        capture_output=True,
        text=True,
        timeout=120,
    )


def test_mensagens():
    assert missing_key_message(settings_from_env({})) is None
    missing = missing_key_message(settings_from_env({"LLM_MODE": "record", "LLM_PROVIDER": "openai"}))
    assert missing and "precisa de OPENAI_API_KEY" in missing and ".env" in missing
    assert missing_key_message(settings_from_env({"LLM_MODE": "live", "OPENAI_API_KEY": "k"})) is None
    refused = auth_failure_message(settings_from_env({"LLM_MODE": "live", "OPENAI_API_KEY": "k"}), " 401 invalid key ")
    assert "recusou a chave (401 invalid key)" in refused and "OPENAI_BASE_URL" in refused and "nada foi gravado" in refused


def test_sem_chave_para_antes_de_comecar(tmp_path):
    result = run_eval({"LLM_MODE": "record", "LLM_PROVIDER": "openai"}, tmp_path)
    # A prova de parar antes de começar é nenhum caso rodar; quantas vezes o pytest
    # repete a mensagem de saída muda com a versão e o terminal (no CI, duas).
    assert result.returncode == 2
    assert "precisa de OPENAI_API_KEY" in result.stdout
    assert "test_case[" not in result.stdout
    assert not (tmp_path / "fixtures").exists()


class Refuse(BaseHTTPRequestHandler):
    calls = 0

    def log_message(self, *args):
        pass

    def do_POST(self):
        Refuse.calls += 1
        self.rfile.read(int(self.headers["content-length"]))
        body = json.dumps({"error": {"message": "Incorrect API key provided", "type": "invalid_request_error", "code": "invalid_api_key"}})
        self.send_response(401)
        self.send_header("content-type", "application/json")
        self.end_headers()
        self.wfile.write(body.encode())


def test_chave_recusada_para_na_primeira_chamada(tmp_path):
    server = HTTPServer(("127.0.0.1", 0), Refuse)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        base = f"http://127.0.0.1:{server.server_address[1]}/v1"
        result = run_eval(
            {"LLM_MODE": "record", "LLM_PROVIDER": "openai", "OPENAI_API_KEY": "chave-falsa", "OPENAI_BASE_URL": base}, tmp_path
        )
    finally:
        server.shutdown()
    # A prova de parar na primeira chamada é o servidor ter recebido uma só.
    assert result.returncode == 2, result.stdout[-2000:]
    assert "recusou a chave" in result.stdout
    assert Refuse.calls == 1
    assert not (tmp_path / "fixtures").exists()
