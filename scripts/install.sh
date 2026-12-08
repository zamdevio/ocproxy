#!/usr/bin/env bash
# Install ocproxy: symlink into PATH. Requires Bun.
set -euo pipefail
cd "$(dirname "$0")/.."
if ! command -v bun >/dev/null 2>&1; then
  echo "Bun is required. Install from https://bun.sh" >&2
  exit 1
fi
mkdir -p "$HOME/.local/bin"
ln -sf "$(pwd)/apps/cli/src/index.ts" "$HOME/.local/bin/ocproxy"
echo "Installed ocproxy -> $HOME/.local/bin/ocproxy"
echo "Ensure $HOME/.local/bin is on PATH."
