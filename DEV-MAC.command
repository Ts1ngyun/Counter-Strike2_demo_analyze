#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
exec /bin/bash app/dev-mac.sh "${1:-start}"
