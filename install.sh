#!/usr/bin/env bash
# install.sh — link ocproxy into PATH and wire shell completions.
set -euo pipefail

REPO_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
CMD_NAME="ocproxy"
INSTALL_DIR=""
SHELL_OVERRIDE=""
NO_COMPLETION=0
UNINSTALL=0

usage() {
  cat <<'EOF'
install.sh — install or remove the ocproxy command and completions

Usage:
  ./install.sh [options]
  ./install.sh --uninstall

Options:
  --path DIR        Install symlink in DIR instead of auto-detecting
  --shell NAME      Force completion shell: bash|zsh|fish
  --no-completion   Install command only, do not modify shell rc files
  --uninstall       Remove command, completions, and rc snippets
  --help            Show this help

By default the symlink goes to the first writable directory already on PATH
(~/.local/bin is preferred). Bash/zsh completions are appended to the active
shell rc inside a guarded block; fish completions are copied directly.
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
  IFS=':' read -ra parts <<< "$PATH"
  for candidate in "${parts[@]}"; do
    [[ -n "$candidate" && -d "$candidate" && -w "$candidate" ]] && { echo "$candidate"; return 0; }
  done
  mkdir -p "$HOME/.local/bin"
  echo "$HOME/.local/bin"
}

detect_shell() {
  local s="${SHELL_OVERRIDE:-${SHELL:-}}"
  s="${s##*/}"
  case "$s" in
    bash|zsh|fish) echo "$s" ;;
    *) echo "" ;;
  esac
}

rc_file_for() {
  case "$1" in
    bash) echo "${HOME}/.bashrc" ;;
    zsh) echo "${HOME}/.zshrc" ;;
    *) echo "" ;;
  esac
}

completion_dir="$HOME/.local/share/ocproxy/completions"
completion_file_for() {
  case "$1" in
    bash) echo "$completion_dir/ocproxy.bash" ;;
    zsh) echo "$completion_dir/_ocproxy" ;;
    fish) echo "$HOME/.config/fish/completions/ocproxy.fish" ;;
    *) echo "" ;;
  esac
}

write_completions() {
  mkdir -p "$completion_dir" "$HOME/.config/fish/completions"

  cat > "$completion_dir/ocproxy.bash" <<'EOF'
_ocproxy() {
  local cur prev
  COMPREPLY=()
  cur="${COMP_WORDS[COMP_CWORD]}"
  prev="${COMP_WORDS[COMP_CWORD-1]}"

  local commands="start stop status logs token deps doctor help models upstream policy tunnel ui"
  local options="--log-level --port --no-cloudflared --install-deps --client --upstream --follow --json --cloudflared --refresh --reveal --rpm --allow --deny --max-body --concurrency --hostname --help"

  case "$prev" in
    --log-level) COMPREPLY=( $(compgen -W "debug info warn error" -- "$cur") ); return 0 ;;
    token) COMPREPLY=( $(compgen -W "add list get remove rename set" -- "$cur") ); return 0 ;;
    ui) COMPREPLY=( $(compgen -W "token" -- "$cur") ); return 0 ;;
    deps) COMPREPLY=( $(compgen -W "check install" -- "$cur") ); return 0 ;;
    upstream) COMPREPLY=( $(compgen -W "list add set remove default" -- "$cur") ); return 0 ;;
    policy) COMPREPLY=( $(compgen -W "client upstream" -- "$cur") ); return 0 ;;
    tunnel) COMPREPLY=( $(compgen -W "set clear status" -- "$cur") ); return 0 ;;
  esac

  if [[ "$cur" == -* ]]; then
    COMPREPLY=( $(compgen -W "$options" -- "$cur") )
  else
    COMPREPLY=( $(compgen -W "$commands" -- "$cur") )
  fi
}
complete -F _ocproxy ocproxy
EOF

  cat > "$completion_dir/_ocproxy" <<'EOF'
#compdef ocproxy
_ocproxy() {
  local -a commands options
  commands=(
    'start:Start proxy and tunnel'
    'stop:Stop proxy and tunnel'
    'status:Show running state'
    'logs:Show or follow logs'
    'token:Manage client tokens'
    'deps:Check or install dependencies'
    'doctor:Alias for deps check'
    'models:List available models'
    'upstream:Manage upstreams'
    'policy:Rate limits and allowlists'
    'tunnel:Configure cloudflared tunnel'
    'ui:Open local UI'
    'help:Show help'
  )
  options=(
    '--log-level[Log level]:level:(debug info warn error)'
    '--port[Use a specific port]:port:'
    '--no-cloudflared[Do not start the tunnel]'
    '--install-deps[Install cloudflared if missing]'
    '--client[Select client]:name:'
    '--upstream[Select upstream]:name:'
    '--follow[Follow logs]'
    '--json[JSON output]'
    '--refresh[Refresh model cache]'
    '--reveal[Show full token]'
    '--rpm[Requests per minute]:n:'
    '--allow[Allowed models]:list:'
    '--deny[Denied models]:list:'
    '--max-body[Max body bytes]:n:'
    '--concurrency[Max concurrent requests]:n:'
    '--cloudflared[Show cloudflared logs]'
    '--hostname[Tunnel hostname]:url:'
  )
  _arguments -s "$options[@]" '1: :->command' '*:: :->args'
  case "$state" in
    command) _describe 'command' commands ;;
    args) _describe 'option' options ;;
  esac
}
compdef _ocproxy ocproxy
EOF

  cat > "$HOME/.config/fish/completions/ocproxy.fish" <<'EOF'
complete -c ocproxy -f
complete -c ocproxy -n '__fish_use_subcommand' -a 'start' -d 'Start proxy and tunnel'
complete -c ocproxy -n '__fish_use_subcommand' -a 'stop' -d 'Stop proxy and tunnel'
complete -c ocproxy -n '__fish_use_subcommand' -a 'status' -d 'Show running state'
complete -c ocproxy -n '__fish_use_subcommand' -a 'logs' -d 'Show or follow logs'
complete -c ocproxy -n '__fish_use_subcommand' -a 'token' -d 'Manage client tokens'
complete -c ocproxy -n '__fish_use_subcommand' -a 'deps' -d 'Check or install dependencies'
complete -c ocproxy -n '__fish_use_subcommand' -a 'doctor' -d 'Alias for deps check'
complete -c ocproxy -n '__fish_use_subcommand' -a 'models' -d 'List available models'
complete -c ocproxy -n '__fish_use_subcommand' -a 'upstream' -d 'Manage upstreams'
complete -c ocproxy -n '__fish_use_subcommand' -a 'policy' -d 'Rate limits and allowlists'
complete -c ocproxy -n '__fish_use_subcommand' -a 'tunnel' -d 'Configure cloudflared tunnel'
complete -c ocproxy -n '__fish_use_subcommand' -a 'ui' -d 'Open local UI'
complete -c ocproxy -n '__fish_use_subcommand' -a 'help' -d 'Show help'
complete -c ocproxy -l log-level -r -a 'debug info warn error' -d 'Log level'
complete -c ocproxy -l port -r -d 'Use a specific port'
complete -c ocproxy -l no-cloudflared -d 'Do not start the tunnel'
complete -c ocproxy -l install-deps -d 'Install cloudflared if missing'
complete -c ocproxy -l client -r -d 'Select client'
complete -c ocproxy -l upstream -r -d 'Select upstream'
complete -c ocproxy -l follow -d 'Follow logs'
complete -c ocproxy -l json -d 'JSON output'
complete -c ocproxy -l refresh -d 'Refresh model cache'
complete -c ocproxy -l reveal -d 'Show full token'
complete -c ocproxy -l rpm -r -d 'Requests per minute'
complete -c ocproxy -l allow -r -d 'Allowed models'
complete -c ocproxy -l deny -r -d 'Denied models'
complete -c ocproxy -l max-body -r -d 'Max body bytes'
complete -c ocproxy -l concurrency -r -d 'Max concurrent requests'
complete -c ocproxy -l cloudflared -d 'Show cloudflared logs'
complete -c ocproxy -l hostname -r -d 'Tunnel hostname'
EOF

  echo "Completions written to: $completion_dir"
}

BEGIN='# >>> ocproxy completion >>>'
END='# <<< ocproxy completion <<<'

wire_rc() {
  local shell="$1" rc line
  rc="$(rc_file_for "$shell")"
  [[ -n "$rc" ]] || return 0
  touch "$rc"
  if grep -qF "$BEGIN" "$rc"; then
    echo "Completion already wired in $rc"
    return 0
  fi
  case "$shell" in
    bash) line="source \"$completion_dir/ocproxy.bash\"" ;;
    zsh)  line="source \"$completion_dir/_ocproxy\"" ;;
    *) return 0 ;;
  esac
  {
    echo ""
    echo "$BEGIN"
    echo "$line"
    echo "$END"
  } >> "$rc"
  echo "Wired completion into $rc"
}

unwire_rc() {
  local shell="$1" rc
  rc="$(rc_file_for "$shell")"
  [[ -f "$rc" ]] || return 0
  if grep -qF "$BEGIN" "$rc"; then
    awk -v b="$BEGIN" -v e="$END" '
      $0 == b {skip=1; next}
      $0 == e {skip=0; next}
      !skip {print}
    ' "$rc" > "${rc}.ocproxy.tmp" && mv "${rc}.ocproxy.tmp" "$rc"
    echo "Removed completion block from $rc"
  fi
}

uninstall() {
  [[ -z "$INSTALL_DIR" ]] && INSTALL_DIR="$(detect_install_dir)"
  local link="$INSTALL_DIR/$CMD_NAME"
  if [[ -L "$link" ]]; then
    rm -f "$link"
    echo "Removed $link"
  else
    echo "No symlink at $link"
  fi
  local shell
  shell="$(detect_shell)"
  if [[ -n "$shell" && "$shell" != "fish" ]]; then unwire_rc "$shell"; fi
  rm -f "$HOME/.config/fish/completions/ocproxy.fish"
  rm -rf "$completion_dir"
  echo "Uninstalled ocproxy command and completions."
  exit 0
}

if [[ "$UNINSTALL" -eq 1 ]]; then
  uninstall
fi

if [[ ! -f "$REPO_DIR/ocproxy.sh" ]]; then
  echo "Cannot find $REPO_DIR/ocproxy.sh"; exit 1
fi

[[ -z "$INSTALL_DIR" ]] && INSTALL_DIR="$(detect_install_dir)"
mkdir -p "$INSTALL_DIR"
ln -sfn "$REPO_DIR/ocproxy.sh" "$INSTALL_DIR/$CMD_NAME"
echo "Linked $CMD_NAME -> $REPO_DIR/ocproxy.sh in $INSTALL_DIR"

if [[ ":$PATH:" != *":$INSTALL_DIR:"* ]]; then
  echo "Warning: $INSTALL_DIR is not on PATH."
  if [[ "$NO_COMPLETION" -eq 0 ]]; then
    shell="$(detect_shell)"
    rc="$(rc_file_for "$shell" 2>/dev/null || true)"
    if [[ -n "$rc" ]]; then
      touch "$rc"
      if ! grep -qF '# >>> ocproxy path >>>' "$rc"; then
        {
          echo ""
          echo '# >>> ocproxy path >>>'
          echo "export PATH=\"$INSTALL_DIR:\$PATH\""
          echo '# <<< ocproxy path <<<'
        } >> "$rc"
        echo "Added $INSTALL_DIR to PATH in $rc"
      fi
    fi
  fi
fi

if [[ "$NO_COMPLETION" -eq 0 ]]; then
  shell="$(detect_shell)"
  if [[ -z "$shell" ]]; then
    echo "Could not detect shell; wrote completions but did not wire rc."
    write_completions
  else
    write_completions
    wire_rc "$shell"
  fi
fi

echo ""
echo "Verify with: $CMD_NAME --help"
