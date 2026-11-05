"""Cliente de LLM do lado Python, usado só pelo juiz. Mesmos três modos da app:
gravado (padrão, sem rede), ao vivo e gravador, e os mesmos provedores, lidos
do mesmo arquivo da app (src/llm/providers.json). As gravações ficam na mesma
pasta da app (fixtures/llm), identificadas pelo hash da pergunta."""

from __future__ import annotations

import hashlib
import json
from collections.abc import Mapping
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Protocol

from .dotenv import environment
from .golden import ROOT

DEFAULT_FIXTURES_DIR = "fixtures/llm"
MODES = ("recorded", "live", "record")

# Uma lista, dois leitores: a app em TypeScript lê o mesmo arquivo. A ordem
# dele é a ordem de preferência quando LLM_PROVIDER não é dito.
PROVIDERS: dict[str, dict[str, str]] = json.loads((ROOT / "src" / "llm" / "providers.json").read_text(encoding="utf-8"))
KEY_VARS = " ou ".join(provider["keyVar"] for provider in PROVIDERS.values())


@dataclass(frozen=True)
class LlmResponse:
    text: str
    model: str
    input_tokens: int | None = None
    output_tokens: int | None = None


class LlmClient(Protocol):
    name: str

    def complete(self, system: str, user: str, max_tokens: int = 300) -> LlmResponse: ...


def request_key(system: str, user: str) -> str:
    """O hash da pergunta, sem o modelo, igual ao requestKey da app: a gravação diz quem respondeu."""
    material = json.dumps({"system": system, "user": user}, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(material.encode("utf-8")).hexdigest()[:16]


class RecordedClient:
    name = "recorded"

    def __init__(self, directory: Path) -> None:
        self.directory = directory

    def complete(self, system: str, user: str, max_tokens: int = 300) -> LlmResponse:
        key = request_key(system, user)
        file = self.directory / f"{key}.json"
        if not file.exists():
            raise FileNotFoundError(
                f'Sem gravação para esta chamada (chave {key}) em {self.directory}. Rode "npm run llm:record" com {KEY_VARS} para gravar.'
            )
        data = json.loads(file.read_text(encoding="utf-8"))
        response = data["response"]
        return LlmResponse(
            text=response["text"],
            model=response["model"],
            input_tokens=response.get("inputTokens"),
            output_tokens=response.get("outputTokens"),
        )


class AnthropicClient:
    name = "anthropic"

    def __init__(self, api_key: str, model: str) -> None:
        import anthropic

        self.sdk = anthropic.Anthropic(api_key=api_key)
        self.model = model

    def complete(self, system: str, user: str, max_tokens: int = 300) -> LlmResponse:
        message = self.sdk.messages.create(
            model=self.model,
            max_tokens=max_tokens,
            system=system,
            messages=[{"role": "user", "content": user}],
        )
        text = "".join(block.text for block in message.content if getattr(block, "type", "") == "text")
        return LlmResponse(
            text=text,
            model=message.model,
            input_tokens=message.usage.input_tokens,
            output_tokens=message.usage.output_tokens,
        )


class OpenAIClient:
    """Chat Completions, com o teto em max_completion_tokens, como na app."""

    name = "openai"

    def __init__(self, api_key: str, model: str) -> None:
        import openai

        self.sdk = openai.OpenAI(api_key=api_key)
        self.model = model

    def complete(self, system: str, user: str, max_tokens: int = 300) -> LlmResponse:
        completion = self.sdk.chat.completions.create(
            model=self.model,
            max_completion_tokens=max_tokens,
            messages=[{"role": "system", "content": system}, {"role": "user", "content": user}],
        )
        choice = completion.choices[0] if completion.choices else None
        text = (choice.message.content if choice else None) or ""
        if choice is not None and choice.finish_reason == "length" and not text:
            raise RuntimeError(
                f"A OpenAI gastou o teto de {max_tokens} tokens sem escrever a resposta (finish_reason=length). "
                "Modelos de raciocínio gastam parte do teto pensando: use um modelo sem raciocínio em LLM_MODEL ou aumente o teto."
            )
        usage = completion.usage
        return LlmResponse(
            text=text,
            model=completion.model,
            input_tokens=usage.prompt_tokens if usage else None,
            output_tokens=usage.completion_tokens if usage else None,
        )


CLIENTS: dict[str, type[AnthropicClient] | type[OpenAIClient]] = {"anthropic": AnthropicClient, "openai": OpenAIClient}


class RecordingClient:
    def __init__(self, inner: LlmClient, directory: Path, model: str) -> None:
        self.inner = inner
        self.directory = directory
        self.model = model
        self.name = f"recording({inner.name})"

    def complete(self, system: str, user: str, max_tokens: int = 300) -> LlmResponse:
        response = self.inner.complete(system, user, max_tokens)
        key = request_key(system, user)
        self.directory.mkdir(parents=True, exist_ok=True)
        recording = {
            "key": key,
            "provider": self.inner.name,
            "model": self.model,
            "request": {"system": system, "user": user, "maxTokens": max_tokens},
            "response": {
                "text": response.text,
                "model": response.model,
                "inputTokens": response.input_tokens,
                "outputTokens": response.output_tokens,
            },
            "recordedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        }
        (self.directory / f"{key}.json").write_text(json.dumps(recording, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        return response


@dataclass(frozen=True)
class LlmSettings:
    mode: str
    provider: str
    model: str
    fixtures_dir: Path
    api_key: str | None = None

    def as_env(self) -> dict[str, str]:
        """As mesmas variáveis, para a app sob teste rodar no mesmo modo, com o mesmo provedor e o mesmo modelo do juiz."""
        env = {"LLM_MODE": self.mode, "LLM_PROVIDER": self.provider, "LLM_MODEL": self.model, "LLM_FIXTURES_DIR": str(self.fixtures_dir)}
        if self.api_key:
            env[PROVIDERS[self.provider]["keyVar"]] = self.api_key
        return env


def provider_from_env(env: Mapping[str, str]) -> str:
    """LLM_PROVIDER manda. Sem ele, o primeiro provedor cuja chave está no ambiente; sem chave nenhuma, o primeiro da lista."""
    explicit = env.get("LLM_PROVIDER")
    if explicit:
        if explicit not in PROVIDERS:
            raise ValueError(f'LLM_PROVIDER inválido: "{explicit}". Use {" ou ".join(PROVIDERS)}.')
        return explicit
    return next((name for name, provider in PROVIDERS.items() if env.get(provider["keyVar"])), next(iter(PROVIDERS)))


def settings_from_env(env: Mapping[str, str] | None = None) -> LlmSettings:
    """Sem env, o ambiente por cima do .env, como na app. Variável vazia vale como ausente: o CI passa inputs vazios como ""."""
    env = environment() if env is None else env
    mode = env.get("LLM_MODE") or "recorded"
    if mode not in MODES:
        raise ValueError(f'LLM_MODE inválido: "{mode}". Use recorded, live ou record.')
    provider = provider_from_env(env)
    fixtures = Path(env.get("LLM_FIXTURES_DIR") or DEFAULT_FIXTURES_DIR)
    if not fixtures.is_absolute():
        fixtures = ROOT / fixtures
    return LlmSettings(
        mode=mode,
        provider=provider,
        model=env.get("LLM_MODEL") or PROVIDERS[provider]["defaultModel"],
        fixtures_dir=fixtures,
        api_key=env.get(PROVIDERS[provider]["keyVar"]) or None,
    )


def missing_key_message(settings: LlmSettings) -> str | None:
    """O que falta para chamar o modelo, ou None quando nada falta (o modo gravado nunca precisa de chave)."""
    if settings.mode == "recorded" or settings.api_key:
        return None
    options = ", ".join(f"{name} ({provider['keyVar']})" for name, provider in PROVIDERS.items())
    return (
        f"LLM_MODE={settings.mode} com o provedor {settings.provider} precisa de {PROVIDERS[settings.provider]['keyVar']}. "
        f"Provedores: {options}; escolha com LLM_PROVIDER. A chave vem do ambiente ou do .env."
    )


def is_auth_error(error: BaseException) -> bool:
    """Chave recusada nos SDKs em Python: os dois põem o código HTTP em status_code."""
    return getattr(error, "status_code", None) in (401, 403)


def auth_failure_message(settings: LlmSettings, detail: str) -> str:
    """Chave recusada pelo provedor: uma mensagem, com onde procurar, em vez de uma falha por caso."""
    key_var = PROVIDERS[settings.provider]["keyVar"]
    base_var = key_var.replace("_API_KEY", "_BASE_URL")
    return (
        f"O provedor {settings.provider} recusou a chave ({detail.strip()}). "
        f"Confira {key_var} (inteira, sem aspas, ativa) e se {base_var} manda a chamada para outro endereço. "
        "O eval parou na primeira chamada; nada foi gravado."
    )


def client_from_settings(settings: LlmSettings) -> LlmClient:
    if settings.mode == "recorded":
        return RecordedClient(settings.fixtures_dir)
    problem = missing_key_message(settings)
    if problem or not settings.api_key:
        raise ValueError(problem)
    live = CLIENTS[settings.provider](settings.api_key, settings.model)
    return live if settings.mode == "live" else RecordingClient(live, settings.fixtures_dir, settings.model)


def response_to_dict(response: LlmResponse) -> dict:
    return asdict(response)
