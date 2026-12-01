"""O .env da raiz, com as mesmas regras da app (src/config/dotenv.ts, que usa
o util.parseEnv do Node): o ambiente manda, e o arquivo só preenche o que
falta. tests/test_dotenv.py confere os dois leitores com o mesmo texto."""

from __future__ import annotations

import os
from collections.abc import Mapping
from pathlib import Path

from .golden import ROOT

DOTENV = ROOT / ".env"
QUOTES = ('"', "'", "`")


def parse_env(text: str) -> dict[str, str]:
    """KEY=valor por linha; # comenta; aspas guardam espaços e #; "\\n" entre aspas duplas vira quebra de linha."""
    values: dict[str, str] = {}
    for raw in text.splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("export "):
            line = line[len("export ") :].lstrip()
        key, sep, value = line.partition("=")
        if not sep:
            continue
        value = value.strip()
        closing = value.find(value[0], 1) if value[:1] in QUOTES else -1
        if closing > 0:
            inner = value[1:closing]
            value = inner.replace("\\n", "\n") if value[0] == '"' else inner
        else:
            value = value.split("#", 1)[0].strip()
        values[key.strip()] = value
    return values


def environment(file: Path = DOTENV, env: Mapping[str, str] | None = None) -> dict[str, str]:
    """O ambiente de verdade por cima do arquivo: uma variável definida, mesmo vazia, nunca é trocada."""
    env = os.environ if env is None else env
    from_file = parse_env(file.read_text(encoding="utf-8")) if file.exists() else {}
    return {**from_file, **env}
