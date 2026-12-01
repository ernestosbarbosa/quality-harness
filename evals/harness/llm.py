"""Cliente de LLM do lado Python, usado só pelo juiz. Mesmos três modos da app:
gravado (padrão, sem rede), ao vivo e gravador. As gravações ficam na mesma
pasta da app (fixtures/llm), identificadas pelo hash da pergunta."""

from __future__ import annotations

import hashlib
import json
import os
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Protocol

from .golden import ROOT

DEFAULT_MODEL = "claude-haiku-5-5"
DEFAULT_FIXTURES_DIR = "fixtures/llm"
MODES = ("recorded", "live", "record")


@dataclass(frozen=True)
class LlmResponse:
    text: str
    model: str
    input_tokens: int | None = None
    output_tokens: int | None = None


class LlmClient(Protocol):
    name: str

    def complete(self, system: str, user: str, max_tokens: int = 300) -> LlmResponse: ...


def request_key(system: str, user: str, model: str) -> str:
    material = json.dumps({"model": model, "system": system, "user": user}, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(material.encode("utf-8")).hexdigest()[:16]


class RecordedClient:
    name = "recorded"

    def __init__(self, directory: Path, model: str) -> None:
        self.directory = directory
        self.model = model

    def complete(self, system: str, user: str, max_tokens: int = 300) -> LlmResponse:
        key = request_key(system, user, self.model)
        file = self.directory / f"{key}.json"
        if not file.exists():
            raise FileNotFoundError(
                f"Sem gravação para esta chamada (chave {key}, modelo {self.model}) em {self.directory}. "
                f'Rode "npm run llm:record" com ANTHROPIC_API_KEY para gravar.'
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


class RecordingClient:
    def __init__(self, inner: LlmClient, directory: Path, model: str) -> None:
        self.inner = inner
        self.directory = directory
        self.model = model
        self.name = f"recording({inner.name})"

    def complete(self, system: str, user: str, max_tokens: int = 300) -> LlmResponse:
        response = self.inner.complete(system, user, max_tokens)
        key = request_key(system, user, self.model)
        self.directory.mkdir(parents=True, exist_ok=True)
        recording = {
            "key": key,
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
    model: str
    fixtures_dir: Path
    api_key: str | None = None

    def as_env(self) -> dict[str, str]:
        """As mesmas variáveis, para a app sob teste rodar no mesmo modo."""
        env = {"LLM_MODE": self.mode, "LLM_MODEL": self.model, "LLM_FIXTURES_DIR": str(self.fixtures_dir)}
        if self.api_key:
            env["ANTHROPIC_API_KEY"] = self.api_key
        return env


def settings_from_env(env: dict[str, str] | None = None) -> LlmSettings:
    env = os.environ if env is None else env
    mode = env.get("LLM_MODE", "recorded")
    if mode not in MODES:
        raise ValueError(f'LLM_MODE inválido: "{mode}". Use recorded, live ou record.')
    fixtures = Path(env.get("LLM_FIXTURES_DIR", DEFAULT_FIXTURES_DIR))
    if not fixtures.is_absolute():
        fixtures = ROOT / fixtures
    return LlmSettings(
        mode=mode, model=env.get("LLM_MODEL", DEFAULT_MODEL), fixtures_dir=fixtures, api_key=env.get("ANTHROPIC_API_KEY") or None
    )


def client_from_settings(settings: LlmSettings) -> LlmClient:
    if settings.mode == "recorded":
        return RecordedClient(settings.fixtures_dir, settings.model)
    if not settings.api_key:
        raise ValueError(f"LLM_MODE={settings.mode} precisa de ANTHROPIC_API_KEY.")
    live = AnthropicClient(settings.api_key, settings.model)
    return live if settings.mode == "live" else RecordingClient(live, settings.fixtures_dir, settings.model)


def response_to_dict(response: LlmResponse) -> dict:
    return asdict(response)
