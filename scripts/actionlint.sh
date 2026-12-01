#!/bin/sh
# actionlint nos workflows (regra 9): o do .venv na raiz quando existe, senão o
# do PATH. Vem de evals/requirements.txt (actionlint-py). Um workflow quebrado
# não roda gate nenhum, por isso ele é conferido antes do commit.
root=$(cd "$(dirname "$0")/.." && pwd)
if [ -x "$root/.venv/bin/actionlint" ]; then exec "$root/.venv/bin/actionlint" "$@"; fi
if command -v actionlint >/dev/null 2>&1; then exec actionlint "$@"; fi
echo "actionlint não está instalado: pip install -r evals/requirements.txt" >&2
exit 1
