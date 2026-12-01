import pytest

from harness.llm import (
    LlmResponse,
    RecordedClient,
    RecordingClient,
    client_from_settings,
    request_key,
    settings_from_env,
)


class FakeLive:
    name = "fake"

    def __init__(self) -> None:
        self.calls = 0

    def complete(self, system: str, user: str, max_tokens: int = 300) -> LlmResponse:
        self.calls += 1
        return LlmResponse(text="4", model="modelo-real", input_tokens=10, output_tokens=1)


def test_request_key_estavel_e_sensivel_ao_modelo():
    assert request_key("s", "u", "m") == request_key("s", "u", "m")
    assert request_key("s", "u", "m") != request_key("s", "u", "m2")
    assert len(request_key("s", "u", "m")) == 16


def test_grava_e_reproduz_sem_chamar_de_novo(tmp_path):
    live = FakeLive()
    recorder = RecordingClient(live, tmp_path, "modelo-real")
    first = recorder.complete("sistema", "pergunta", max_tokens=5)
    assert first.text == "4"
    assert len(list(tmp_path.glob("*.json"))) == 1
    replay = RecordedClient(tmp_path, "modelo-real").complete("sistema", "pergunta")
    assert replay == first
    assert live.calls == 1


def test_sem_gravacao_falha_dizendo_como_gravar(tmp_path):
    with pytest.raises(FileNotFoundError, match="npm run llm:record"):
        RecordedClient(tmp_path, "m").complete("a", "b")


def test_settings_padrao_e_variaveis(tmp_path):
    default = settings_from_env({})
    assert default.mode == "recorded"
    assert default.model == "claude-haiku-5-5"
    assert default.fixtures_dir.name == "llm"
    custom = settings_from_env({"LLM_MODE": "live", "LLM_MODEL": "x", "LLM_FIXTURES_DIR": str(tmp_path), "ANTHROPIC_API_KEY": "k"})
    assert custom.mode == "live" and custom.model == "x" and custom.fixtures_dir == tmp_path and custom.api_key == "k"
    assert custom.as_env()["LLM_MODE"] == "live"
    assert "ANTHROPIC_API_KEY" in custom.as_env()
    assert "ANTHROPIC_API_KEY" not in default.as_env()


def test_modo_invalido_e_chave_obrigatoria():
    with pytest.raises(ValueError, match="LLM_MODE inválido"):
        settings_from_env({"LLM_MODE": "fake"})
    with pytest.raises(ValueError, match="ANTHROPIC_API_KEY"):
        client_from_settings(settings_from_env({"LLM_MODE": "record"}))
    assert client_from_settings(settings_from_env({})).name == "recorded"
