import json
from types import SimpleNamespace

import pytest

from harness.llm import (
    CLIENTS,
    PROVIDERS,
    LlmResponse,
    OpenAIClient,
    RecordedClient,
    RecordingClient,
    client_from_settings,
    provider_from_env,
    request_key,
    settings_from_env,
)


class FakeLive:
    name = "fake"

    def __init__(self) -> None:
        self.calls = 0

    def complete(self, system: str, user: str, max_tokens: int = 300) -> LlmResponse:
        self.calls += 1
        return LlmResponse(text="4", model="modelo-real-2026", input_tokens=10, output_tokens=1)


def test_request_key_estavel_ignora_o_modelo_e_muda_com_o_texto():
    assert request_key("s", "u") == request_key("s", "u")
    assert request_key("s", "u") != request_key("s", "u2")
    assert request_key("s", "u") != request_key("s2", "u")
    assert len(request_key("s", "u")) == 16


def test_request_key_e_a_mesma_da_app():
    # O mesmo valor está em test/llm.test.ts: a mesma pergunta dá a mesma chave nas duas linguagens.
    assert request_key("Você é um triador.", 'Relato: "checkout" não abre\n\tno Safari') == "f154b9ebd5c0b219"


def test_grava_quem_respondeu_e_reproduz_sem_chamar_de_novo(tmp_path):
    live = FakeLive()
    recorder = RecordingClient(live, tmp_path, "modelo-real")
    first = recorder.complete("sistema", "pergunta", max_tokens=5)
    assert first.text == "4"
    files = list(tmp_path.glob("*.json"))
    assert [file.name for file in files] == [f"{request_key('sistema', 'pergunta')}.json"]
    saved = json.loads(files[0].read_text(encoding="utf-8"))
    assert (saved["provider"], saved["model"], saved["response"]["model"]) == ("fake", "modelo-real", "modelo-real-2026")
    replay = RecordedClient(tmp_path).complete("sistema", "pergunta")
    assert replay == first
    assert live.calls == 1


def test_sem_gravacao_falha_dizendo_como_gravar(tmp_path):
    with pytest.raises(FileNotFoundError, match='npm run llm:record" com ANTHROPIC_API_KEY ou OPENAI_API_KEY'):
        RecordedClient(tmp_path).complete("a", "b")


def test_provedor_explicito_pela_chave_ou_o_primeiro():
    assert provider_from_env({}) == "anthropic"
    assert provider_from_env({"OPENAI_API_KEY": "o"}) == "openai"
    assert provider_from_env({"ANTHROPIC_API_KEY": "a", "OPENAI_API_KEY": "o"}) == "anthropic"
    assert provider_from_env({"LLM_PROVIDER": "openai", "ANTHROPIC_API_KEY": "a"}) == "openai"
    assert provider_from_env({"LLM_PROVIDER": "", "OPENAI_API_KEY": "o"}) == "openai"
    with pytest.raises(ValueError, match='LLM_PROVIDER inválido: "gemini". Use anthropic ou openai'):
        provider_from_env({"LLM_PROVIDER": "gemini"})


def test_todo_provedor_da_lista_tem_cliente():
    assert set(CLIENTS) == set(PROVIDERS)


def test_settings_padrao_e_variaveis(tmp_path):
    default = settings_from_env({})
    assert (default.mode, default.provider, default.model) == ("recorded", "anthropic", "claude-haiku-5-5")
    assert default.fixtures_dir.name == "llm"
    assert settings_from_env({"LLM_MODE": "", "LLM_MODEL": "", "LLM_FIXTURES_DIR": ""}) == default
    custom = settings_from_env({"LLM_MODE": "live", "LLM_MODEL": "x", "LLM_FIXTURES_DIR": str(tmp_path), "ANTHROPIC_API_KEY": "k"})
    assert custom.mode == "live" and custom.model == "x" and custom.fixtures_dir == tmp_path and custom.api_key == "k"
    assert custom.as_env()["LLM_MODE"] == "live"
    assert "ANTHROPIC_API_KEY" in custom.as_env()
    assert "ANTHROPIC_API_KEY" not in default.as_env()


def test_openai_tem_o_seu_modelo_e_a_sua_chave_e_a_app_recebe_as_mesmas():
    settings = settings_from_env({"LLM_MODE": "record", "OPENAI_API_KEY": "o", "ANTHROPIC_API_KEY": "a", "LLM_PROVIDER": "openai"})
    assert (settings.provider, settings.model, settings.api_key) == ("openai", PROVIDERS["openai"]["defaultModel"], "o")
    env = settings.as_env()
    assert env["LLM_PROVIDER"] == "openai" and env["LLM_MODEL"] == settings.model and env["OPENAI_API_KEY"] == "o"
    assert "ANTHROPIC_API_KEY" not in env


def test_modo_invalido_e_chave_obrigatoria():
    with pytest.raises(ValueError, match="LLM_MODE inválido"):
        settings_from_env({"LLM_MODE": "fake"})
    with pytest.raises(ValueError, match="precisa de ANTHROPIC_API_KEY"):
        client_from_settings(settings_from_env({"LLM_MODE": "record"}))
    with pytest.raises(ValueError, match="precisa de OPENAI_API_KEY.*escolha com LLM_PROVIDER"):
        client_from_settings(settings_from_env({"LLM_MODE": "record", "LLM_PROVIDER": "openai"}))
    assert client_from_settings(settings_from_env({})).name == "recorded"
    assert client_from_settings(settings_from_env({"LLM_MODE": "record", "OPENAI_API_KEY": "o"})).name == "recording(openai)"


def fake_completion(content, finish_reason="stop", usage=True, choices=True):
    message = SimpleNamespace(content=content)
    return SimpleNamespace(
        model="gpt-4.1-mini-2025-04-14",
        choices=[SimpleNamespace(finish_reason=finish_reason, message=message)] if choices else [],
        usage=SimpleNamespace(prompt_tokens=42, completion_tokens=7) if usage else None,
    )


class FakeCompletions:
    def __init__(self, completion) -> None:
        self.completion = completion
        self.calls: list[dict] = []

    def create(self, **kwargs):
        self.calls.append(kwargs)
        return self.completion


def openai_with(completion) -> tuple[OpenAIClient, FakeCompletions]:
    client = OpenAIClient("k", "gpt-4.1-mini")
    completions = FakeCompletions(completion)
    client.sdk = SimpleNamespace(chat=SimpleNamespace(completions=completions))
    return client, completions


def test_openai_manda_mensagens_e_teto_e_le_texto_modelo_e_tokens():
    client, completions = openai_with(fake_completion("4"))
    response = client.complete("sistema", "pergunta", max_tokens=20)
    assert completions.calls == [
        {
            "model": "gpt-4.1-mini",
            "max_completion_tokens": 20,
            "messages": [{"role": "system", "content": "sistema"}, {"role": "user", "content": "pergunta"}],
        }
    ]
    assert response == LlmResponse(text="4", model="gpt-4.1-mini-2025-04-14", input_tokens=42, output_tokens=7)


def test_openai_sem_conteudo_sem_escolha_ou_sem_uso_nao_inventa_nada():
    assert openai_with(fake_completion(None))[0].complete("s", "u").text == ""
    assert openai_with(fake_completion("4", choices=False))[0].complete("s", "u").text == ""
    response = openai_with(fake_completion("4", usage=False))[0].complete("s", "u")
    assert (response.input_tokens, response.output_tokens) == (None, None)


def test_openai_teto_gasto_sem_texto_falha_alto_e_cortado_com_texto_segue():
    client, _ = openai_with(fake_completion("", finish_reason="length"))
    with pytest.raises(RuntimeError, match=r"teto de 300 tokens sem escrever a resposta \(finish_reason=length\)"):
        client.complete("s", "u")
    assert openai_with(fake_completion("Nota", finish_reason="length"))[0].complete("s", "u", max_tokens=1).text == "Nota"
