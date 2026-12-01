#!/bin/sh
# O Python dos evals: o do .venv na raiz quando existe, senão o python3 do
# sistema. Assim os hooks e os scripts do npm acham o pytest e o ruff
# instalados no venv mesmo com o venv desativado. Rode com `sh scripts/py.sh`.
root=$(cd "$(dirname "$0")/.." && pwd)
if [ -x "$root/.venv/bin/python" ]; then exec "$root/.venv/bin/python" "$@"; fi
exec python3 "$@"
