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
    --tunnel NAME                 Override tunnel name for this run
    --hostname URL                Override hostname for this run
    --client NAME                 Select client (informational)
    --upstream NAME               Select upstream (informational)

  ocproxy stop                  Stop proxy + cloudflared
  ocproxy restart [options]     Stop, then start again
  ocproxy status                Show running state
  ocproxy logs [--follow] [--client N] [--upstream N] [--json] [--cloudflared] [id]
  ocproxy logs delete [--run N] [--file F] [--client N] [--upstream N]
                      [--all] [--truncate] [--yes]
  <command> -h|--help       show command help

  ocproxy token add|list|get|remove|rename|update NAME [VALUE]
              [--upstream N] [--upstream M] [--protocol P] [--reveal]
  ocproxy upstream list|add|set|remove|default
  ocproxy policy client|upstream NAME [--rpm N] [--allow m,m] [--deny m,m]
                     [--max-body N] [--concurrency N]
  ocproxy tunnel list|use|create|set|clear|status|get|login|check|dns|route
  ocproxy models [--upstream NAME] [--json] [--refresh]
  ocproxy ui [--port PORT]       Start UI in the background
  ocproxy ui status | stop
  ocproxy ui token set|get|remove [VALUE]

  ocproxy deps check|install      (alias: ocproxy doctor)
EOF
}

cmd_sub_help() {
  case "$1" in
    start) cat <<'EOF'
ocproxy start — start proxy and cloudflared
Usage: ocproxy start [options]
  --log-level LEVEL   debug|info|warn|error (default info)
  --port N            use a specific port (default auto)
  --no-cloudflared    do not start a tunnel
  --install-deps      install cloudflared if missing
  --tunnel NAME       override tunnel name for this run
  --hostname URL      override hostname for this run
  --client NAME       informational client selector
  --upstream NAME     informational upstream selector
  -h, --help          show this help
If already running, prints status and exits successfully.
EOF
      ;;
    stop) cat <<'EOF'
ocproxy stop — stop proxy and cloudflared
Usage: ocproxy stop [-h|--help]
EOF
      ;;
    restart) cat <<'EOF'
ocproxy restart — stop, then start proxy and cloudflared
Usage: ocproxy restart [start options]
Accepts the same options as: ocproxy start --help
EOF
      ;;
    status) cat <<'EOF'
ocproxy status — show proxy/tunnel/run state
Usage: ocproxy status [-h|--help]
EOF
      ;;
    logs) cat <<'EOF'
ocproxy logs — read or delete logs
Usage:
  ocproxy logs [--follow] [--client N] [--upstream N] [--json]
               [--cloudflared] [run-id]
  ocproxy logs delete [options]

Delete options:
  --run RUN           run id (default current)
  --file NAME         proxy.jsonl|proxy.log|cloudflared.log|errors.log|clients/N.log|upstreams/N.log
  --client NAME       delete that client's log
  --upstream NAME     delete that upstream's log
  --all               delete all files in the selected run
  --truncate          empty files instead of deleting them
  --yes               skip confirmation
  -h, --help          show this help
EOF
      ;;
    token) cat <<'EOF'
ocproxy token — manage client tokens
Usage:
  ocproxy token add|set NAME VALUE [--upstream N] [--upstream M] [--protocol P]
  ocproxy token update NAME [--upstream N] [--upstream M] [--protocol P]
  ocproxy token list [--names]
  ocproxy token get NAME [--reveal]
  ocproxy token remove NAME
  ocproxy token rename OLD NEW
Multiple --upstream flags make a client try each in order. Model routing:
  <upstream>:<model> forces one. <upstream>-<model> aliases are stripped and
  matched. Otherwise the first upstream whose catalog contains the model wins.
  Add --upstream twice to enable this.
Aliases: set opencode|session|cursor|ui targets upstream/UI secrets.
EOF
      ;;
    upstream) cat <<'EOF'
ocproxy upstream — manage upstreams
Usage:
  ocproxy upstream list [--names]
  ocproxy upstream add NAME --type TYPE [--base-url URL] [--api-key KEY]
                            [--session SES] [--no-session]
  ocproxy upstream set NAME FIELD VALUE
  ocproxy upstream remove NAME
  ocproxy upstream default NAME
EOF
      ;;
    policy) cat <<'EOF'
ocproxy policy — limits and allowlists
Usage:
  ocproxy policy client NAME [--rpm N] [--allow m,m] [--deny m,m] [--max-body N]
  ocproxy policy upstream NAME [--rpm N] [--concurrency N]
EOF
      ;;
    tunnel) cat <<'EOF'
ocproxy tunnel — cloudflared tunnel configuration
Usage:
  ocproxy tunnel list              list tunnels in the logged-in account
  ocproxy tunnel use NAME [--hostname URL] [--no-create]
  ocproxy tunnel create NAME [--hostname URL]
  ocproxy tunnel set NAME ...      alias for use
  ocproxy tunnel clear
  ocproxy tunnel status|get
  ocproxy tunnel login [--force]   browser login; replaces invalid cert
  ocproxy tunnel check [NAME] [--force]
  ocproxy tunnel dns               check hostname CNAME against tunnel ID
  ocproxy tunnel route [NAME] [--hostname URL] [--no-save]
If the tunnel does not exist — or exists but its credentials are not on this
machine — use/create creates a local tunnel automatically (name gets a short suffix).
Named tunnels require a domain managed by the logged-in Cloudflare account.
Quick trycloudflare.com URLs are random and cannot be custom-named.
EOF
      ;;
    models) cat <<'EOF'
ocproxy models — list models from upstream catalogs
Usage: ocproxy models [--upstream NAME] [--client NAME] [--json] [--refresh]
Cache expires after 6 hours; --refresh forces a live fetch.
EOF
      ;;
    ui) cat <<'EOF'
ocproxy ui — local dashboard
Usage:
  ocproxy ui [--port N]       start in background (port auto if omitted)
  ocproxy ui status | stop | restart
  ocproxy ui token set|get|remove [VALUE]
The ?token= URL is consumed once and replaced with an HttpOnly cookie.
EOF
      ;;
    deps) cat <<'EOF'
ocproxy deps — dependency management
Usage: ocproxy deps check|install
Checks node>=18, python3, cloudflared. Install uses npm -> pnpm -> brew.
EOF
      ;;
    doctor) echo "Alias for: ocproxy deps check";;
    *) cmd_help ;;
  esac
}

if [[ $# -gt 1 ]]; then
  ocproxy_help_flag=0
  for ocproxy_arg in "${@:2}"; do
    case "$ocproxy_arg" in
      -h|--help) ocproxy_help_flag=1 ;;
    esac
  done
  if [[ "$ocproxy_help_flag" -eq 1 ]]; then cmd_sub_help "$1"; exit 0; fi
fi

case "${1:-}" in
  ""|help|--help|-h) cmd_help ;;
  start) shift; cmd_start "$@" ;;
  stop) cmd_stop ;;
  restart) shift; cmd_restart "$@" ;;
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
