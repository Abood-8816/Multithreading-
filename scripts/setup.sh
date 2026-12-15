#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")/.."
for program in python3 java javac gcc node npm; do
  command -v "$program" >/dev/null || { printf 'Missing dependency: %s\n' "$program" >&2; exit 1; }
done
venv="${SEARCH_ENGINE_VENV:-.venv}"
python3 -m venv "$venv"
"$venv/bin/python" -m pip install -r backend/requirements.txt
bash scripts/build-engines.sh
npm --prefix frontend ci
npm --prefix frontend run build
