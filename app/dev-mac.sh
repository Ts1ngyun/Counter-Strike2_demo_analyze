#!/bin/bash
# Apple Silicon development only; Windows remains the supported release target.
set -euo pipefail
cd "$(dirname "$0")"
if [[ "$(uname -s)" != Darwin || "$(uname -m)" != arm64 ]]; then
  echo 'Use a native Apple Silicon terminal (not Rosetta).'; exit 1
fi
mode="${1:-start}"
case "$mode" in setup|start|frontend|test) ;; *) echo 'Usage: bash app/dev-mac.sh [setup|start|frontend|test]'; exit 2;; esac
if [[ "$mode" == setup ]]; then
  python_bin="${PYTHON:-python3.12}"
  "$python_bin" -c 'import platform,sys; assert sys.version_info[:2] == (3,12) and platform.machine() == "arm64", "Native arm64 Python 3.12 is required"'
  "$python_bin" -m venv .venv
  .venv/bin/python -m pip install -r requirements.lock
  command -v npm >/dev/null || { echo 'Install Node.js 24 LTS first.'; exit 1; }
  (cd frontend && npm ci && npm run build)
  echo 'Ready. Run: bash app/dev-mac.sh start'
  exit 0
fi
if [[ ! -x .venv/bin/python ]]; then echo 'Run: bash app/dev-mac.sh setup'; exit 1; fi
export PYTHONUTF8=1
case "$mode" in
  start)
    [[ -f frontend/dist/index.html ]] || { echo 'Build frontend first: cd app/frontend && npm run build'; exit 1; }
    echo 'Development preview: http://127.0.0.1:8765 — Ctrl+C to stop'
    exec .venv/bin/python -m uvicorn backend.main:app --host 127.0.0.1 --port 8765
    ;;
  frontend) cd frontend; exec npm run dev ;;
  test) exec .venv/bin/python -m pytest tests -q ;;
esac
