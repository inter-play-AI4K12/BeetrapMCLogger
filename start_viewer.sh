#!/usr/bin/env zsh
set -euo pipefail

SCRIPT_DIR="${0:A:h}"

if ! python3 -c "import certifi" >/dev/null 2>&1; then
  python3 -m pip install -r "$SCRIPT_DIR/requirements.txt"
fi

cd "$SCRIPT_DIR/viewer"

if [[ ! -d node_modules ]]; then
  npm install
fi

npm run build
cd "$SCRIPT_DIR"
exec python3 server.py "$@"
