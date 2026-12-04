#!/usr/bin/env bash
set -euo pipefail

SOURCE="${BASH_SOURCE[0]}"
while [[ -L "$SOURCE" ]]; do
  DIR="$(cd -P -- "$(dirname -- "$SOURCE")" && pwd)"
  SOURCE="$(readlink -- "$SOURCE")"
  [[ "$SOURCE" != /* ]] && SOURCE="$DIR/$SOURCE"
done
BASE_DIR="$(cd -P -- "$(dirname -- "$SOURCE")" && pwd)"

for helper in globals runtime json; do
  # shellcheck source=/dev/null
  source "$BASE_DIR/lib/$helper.sh"
done
for module in style tokens upstreams policy tunnel deps process logs models ui; do
  # shellcheck source=/dev/null
  source "$BASE_DIR/core/$module.sh"
done

cmd_help() {
  cat <<'EOF'
ocproxy - proxy manager for OpenCode and other AI upstreams

Usage:
  ocproxy                       Show this help
  ocproxy help                  Show this help

  ocproxy start [options]       Start proxy + cloudflared
    --log-level LEVEL             debug|info|warn|error
    --port PORT                   Use a specific port
    --no-cloudflared              Do not start the tunnel
    --install-deps                Install cloudflared if missing
    --client NAME                 Select client (informational)
    --upstream NAME               Select upstream (informational)

  ocproxy stop                  Stop proxy + cloudflared
  ocproxy status                Show running state
  ocproxy logs [--follow] [--client N] [--upstream N] [--json] [--cloudflared] [id]

  ocproxy token add|list|get|remove|rename NAME [VALUE]
  ocproxy upstream list|add|set|remove|default
  ocproxy policy client|upstream NAME [--rpm N] [--allow m,m] [--deny m,m]
                     [--max-body N] [--concurrency N]
  ocproxy tunnel set|clear|status
  ocproxy models [--upstream NAME] [--json] [--refresh]
  ocproxy ui [--port PORT]       Start UI in the background
  ocproxy ui status | stop
  ocproxy ui token set|get|remove [VALUE]

  ocproxy deps check|install      (alias: ocproxy doctor)
EOF
}

case "${1:-}" in
  ""|help|--help|-h) cmd_help ;;
  start) shift; cmd_start "$@" ;;
  stop) cmd_stop ;;
  status) cmd_status ;;
  logs) shift; cmd_logs "$@" ;;
  token) shift; cmd_token "$@" ;;
  upstream) shift; cmd_upstream "$@" ;;
  policy) shift; cmd_policy "$@" ;;
  tunnel) shift; cmd_tunnel "$@" ;;
  models) shift; cmd_models "$@" ;;
  ui) shift; cmd_ui "$@" ;;
  deps) shift; case "${1:-check}" in check) cmd_deps_check ;; install) cmd_deps_install ;; *) echo "Usage: ocproxy deps check|install"; exit 1 ;; esac ;;
  doctor) cmd_deps_check ;;
  *) echo "Unknown command: $1"; echo; cmd_help; exit 1 ;;
esac
