#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")/.."
venv="${SEARCH_ENGINE_VENV:-.venv}"
if [[ ! -x "$venv/bin/python" || ! -f frontend/dist/index.html || ! -x build/c-parallel ]]; then
  printf 'Build the app first with: bash scripts/setup.sh\n' >&2
  exit 1
fi
exec "$venv/bin/python" -m uvicorn backend.app:app --host 127.0.0.1 --port "${SEARCH_ENGINE_PORT:-8765}"
