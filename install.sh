#!/usr/bin/env bash
# install.sh — link ocproxy into PATH and wire shell completions.
set -euo pipefail

REPO_DIR="$(cd -P -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
COMP_SRC="$REPO_DIR/completions"
CMD_NAME="ocproxy"
INSTALL_DIR=""
SHELL_OVERRIDE=""
NO_COMPLETION=0
UNINSTALL=0
COMP_DIR="$HOME/.local/share/ocproxy/completions"

BEGIN='# >>> ocproxy completion >>>'
END='# <<< ocproxy completion <<<'
PATH_BEGIN='# >>> ocproxy path >>>'
PATH_END='# <<< ocproxy path <<<'

usage() {
  cat <<'EOF'
install.sh — install or remove the ocproxy command and completions

Usage:
  ./install.sh [options]
  ./install.sh --uninstall

Options:
  --path DIR        Install symlink in DIR instead of auto-detecting
  --shell NAME      Force completion shell: bash|zsh|fish
  --no-completion   Install command only; do not touch shell rc files
  --uninstall       Remove command, completions, and rc snippets
  --help            Show this help

By default the symlink goes to the first writable directory already on PATH
(~/.local/bin is preferred). Completion sources live in ./completions and are
copied into the standard user-level locations; bash/zsh rc files are edited
only inside a guarded block.
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --path) INSTALL_DIR="${2:-}"; shift 2 ;;
    --shell) SHELL_OVERRIDE="${2:-}"; shift 2 ;;
    --no-completion) NO_COMPLETION=1; shift ;;
    --uninstall) UNINSTALL=1; shift ;;
    --help|-h) usage; exit 0 ;;
    *) echo "Unknown option: $1"; usage; exit 1 ;;
  esac
done

detect_install_dir() {
  local candidate
  for candidate in "$HOME/.local/bin" "$HOME/bin"; do
    if [[ -d "$candidate" && ":$PATH:" == *":$candidate:"* && -w "$candidate" ]]; then
      echo "$candidate"; return 0
    fi
  done
  local IFS=':'
  for candidate in $PATH; do
    [[ -n "$candidate" && -d "$candidate" && -w "$candidate" ]] && { echo "$candidate"; return 0; }
  done
  mkdir -p "$HOME/.local/bin"
  echo "$HOME/.local/bin"
}

detect_shell() {
  local s="${SHELL_OVERRIDE:-${SHELL:-}}"
  s="${s##*/}"
  case "$s" in bash|zsh|fish) echo "$s" ;; *) echo "" ;; esac
}

rc_file_for() {
  case "$1" in bash) echo "$HOME/.bashrc" ;; zsh) echo "$HOME/.zshrc" ;; *) echo "" ;; esac
}

remove_block() {
  local rc="$1" begin="$2" end="$3"
  [[ -f "$rc" ]] || return 0
  if grep -qF "$begin" "$rc"; then
    awk -v b="$begin" -v e="$end" '
      $0 == b { skip = 1; next }
      $0 == e { skip = 0; next }
      !skip { print }
    ' "$rc" > "${rc}.ocproxy.tmp" && mv "${rc}.ocproxy.tmp" "$rc"
    echo "Removed completion block from $rc"
  fi
}

append_block() {
  local rc="$1" begin="$2" end="$3" line="$4"
  touch "$rc"
  grep -qF "$begin" "$rc" && { echo "Completion already wired in $rc"; return 0; }
  {
    echo ""
    echo "$begin"
    echo "$line"
    echo "$end"
  } >> "$rc"
  echo "Wired completion into $rc"
}

install_completions() {
  local shell
  shell="$(detect_shell)"
  [[ -d "$COMP_SRC" ]] || { echo "Completion sources missing: $COMP_SRC"; return 1; }
  mkdir -p "$COMP_DIR" "$HOME/.config/fish/completions"

  case "$shell" in
    bash)
      cp "$COMP_SRC/ocproxy.bash" "$COMP_DIR/ocproxy.bash"
      append_block "$(rc_file_for bash)" "$BEGIN" "$END" "source \"$COMP_DIR/ocproxy.bash\""
      ;;
    zsh)
      cp "$COMP_SRC/_ocproxy" "$COMP_DIR/_ocproxy"
      append_block "$(rc_file_for zsh)" "$BEGIN" "$END" "source \"$COMP_DIR/_ocproxy\""
      ;;
    fish)
      cp "$COMP_SRC/ocproxy.fish" "$HOME/.config/fish/completions/ocproxy.fish"
      echo "Wired fish completion"
      ;;
    *)
      cp "$COMP_SRC/ocproxy.bash" "$COMP_DIR/ocproxy.bash"
      cp "$COMP_SRC/_ocproxy" "$COMP_DIR/_ocproxy"
      cp "$COMP_SRC/ocproxy.fish" "$HOME/.config/fish/completions/ocproxy.fish"
      echo "Could not detect shell; installed all completion files. Source the one you use."
      ;;
  esac
}

uninstall() {
  [[ -z "$INSTALL_DIR" ]] && INSTALL_DIR="$(detect_install_dir)"
  local link="$INSTALL_DIR/$CMD_NAME"
  if [[ -L "$link" ]]; then rm -f "$link"; echo "Removed $link"; else echo "No symlink at $link"; fi

  remove_block "$HOME/.bashrc" "$BEGIN" "$END"
  remove_block "$HOME/.zshrc" "$BEGIN" "$END"
  remove_block "$HOME/.bashrc" "$PATH_BEGIN" "$PATH_END"
  remove_block "$HOME/.zshrc" "$PATH_BEGIN" "$PATH_END"
  rm -f "$HOME/.config/fish/completions/ocproxy.fish"
  rm -rf "$COMP_DIR"
  echo "Uninstalled ocproxy command and completions."
  exit 0
}

[[ "$UNINSTALL" -eq 1 ]] && uninstall

[[ -f "$REPO_DIR/ocproxy.sh" ]] || { echo "Cannot find $REPO_DIR/ocproxy.sh"; exit 1; }

[[ -z "$INSTALL_DIR" ]] && INSTALL_DIR="$(detect_install_dir)"
mkdir -p "$INSTALL_DIR"
ln -sfn "$REPO_DIR/ocproxy.sh" "$INSTALL_DIR/$CMD_NAME"
echo "Linked $CMD_NAME -> $REPO_DIR/ocproxy.sh in $INSTALL_DIR"

if [[ ":$PATH:" != *":$INSTALL_DIR:"* && "$NO_COMPLETION" -eq 0 ]]; then
  local_shell="$(detect_shell)"
  rc="$(rc_file_for "$local_shell" 2>/dev/null || true)"
  if [[ -n "$rc" ]]; then
    touch "$rc"
    if ! grep -qF "$PATH_BEGIN" "$rc"; then
      {
        echo ""
        echo "$PATH_BEGIN"
        echo "export PATH=\"$INSTALL_DIR:\$PATH\""
        echo "$PATH_END"
      } >> "$rc"
      echo "Added $INSTALL_DIR to PATH in $rc"
    fi
  fi
fi

[[ "$NO_COMPLETION" -eq 0 ]] && install_completions

echo ""
echo "Verify with: $CMD_NAME --help"
