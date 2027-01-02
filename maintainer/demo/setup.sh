#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

print_help() {
  cat <<'EOF'
ocproxy demo setup (Linux / macOS / WSL / Git Bash)

Usage:
  bash maintainer/demo/setup.sh [options]

Options:
  -y, --yes       Install missing dependencies without prompting
  --check         Check only (default); never modifies the machine
  --force         Re-run pnpm install and recreate the Python venv
  --skip-chrome   Do not require Chrome
  -h, --help      Show this help

This wrapper finds or installs Bun, then runs scripts/setup.ts, which checks
bun, pnpm, repo deps, cuthol, the tts-command extension, uv/Python, ffmpeg and
Chrome. With --yes it auto-installs what it safely can and creates the Python
venv at maintainer/demo/.work/.venv using uv.

Examples:
  bash maintainer/demo/setup.sh
  bash maintainer/demo/setup.sh --yes
  bun maintainer/demo/scripts/rebuild.ts --yes
EOF
}

for arg in "$@"; do
  case "$arg" in
    -h|--help)
      print_help
      exit 0
      ;;
  esac
done

yes=0
for arg in "$@"; do
  case "$arg" in
    -y|--yes) yes=1 ;;
  esac
done

bun_bin="$(command -v bun || true)"
if [ -z "$bun_bin" ] && [ -x "$HOME/.bun/bin/bun" ]; then
  bun_bin="$HOME/.bun/bin/bun"
fi
if [ -z "$bun_bin" ]; then
  if [ "$yes" -eq 1 ] && command -v curl >/dev/null 2>&1; then
    echo "bun not found; installing Bun…"
    curl -fsSL https://bun.sh/install | bash
    export PATH="$HOME/.bun/bin:$PATH"
    bun_bin="$(command -v bun || true)"
    if [ -z "$bun_bin" ] && [ -x "$HOME/.bun/bin/bun" ]; then
      bun_bin="$HOME/.bun/bin/bun"
    fi
  fi
fi
if [ -z "$bun_bin" ]; then
  echo "bun not found. Install it with: curl -fsSL https://bun.sh/install | bash" >&2
  echo "Then re-run: bash maintainer/demo/setup.sh --yes" >&2
  exit 1
fi

if [ ! -f "$here/scripts/setup.ts" ]; then
  echo "setup script missing: $here/scripts/setup.ts" >&2
  exit 1
fi

exec "$bun_bin" "$here/scripts/setup.ts" "$@"
