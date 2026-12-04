cmd_ui() {
  ensure_config
  if [[ "${1:-}" == "token" ]]; then
    case "${2:-}" in
      set) cfg_set ui token "${3:-}"; echo "UI token saved: $(mask "${3:-}")" ;;
      get) echo "$(mask "$(cfg_get ui token)")" ;;
      remove) cfg_remove ui token; echo "UI token removed" ;;
      *) echo "Usage: ocproxy ui token set|get|remove [VALUE]"; exit 1 ;;
    esac
    return 0
  fi

  local port=8787
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --port) port="${2:-8787}"; shift 2 ;;
      --host) echo "--host requires a UI token; set with: ocproxy ui token set <value>"; shift 2 ;;
      *) echo "Unknown option: $1"; exit 1 ;;
    esac
  done

  local ui_token
  ui_token="$(cfg_get ui token)"
  if [[ -n "$ui_token" ]]; then
    sty_title "ocproxy UI"
    sty_kv "open" "http://127.0.0.1:${port}/?token=${ui_token}"
    sty_dim "The token is consumed on first visit and removed from the URL."
  else
    sty_title "ocproxy UI"
    sty_kv "open" "http://127.0.0.1:${port}/"
  fi
  exec node "$BASE_DIR/ui/server.mjs" --port "$port" --host 127.0.0.1
}
